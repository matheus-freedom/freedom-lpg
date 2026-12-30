// ============================================================
// FREEDOMLPG — Netlify Function: sincronizar-turmas
// ------------------------------------------------------------
// Leva as turmas da Freedom Gestão para "Minhas Turmas" do LPG, com o
// caminho preenchido pelas chamadas.
//
// Quem chama é a própria Gestão, com o token de quem está logado lá. Os
// dados são lidos com ESSE token (valem as regras da Gestão; o LPG não
// guarda chave dela) e gravados com a chave do LPG.
//
// Pedido: { tokenGestao, turmaId?, gravar?, automatica? }
//   turmaId  só essa turma (depois de salvar uma chamada)
//   gravar   sem isso é ENSAIO: devolve o relatório e não grava nada
//   listar   só responde quais aulas do LPG estão no caminho da turmaId
//   automatica  a que roda sozinha uma vez por dia
//
// Da Gestão só saem dados da turma e das aulas. Dos alunos, só o
// primeiro nome.
// ============================================================
const { HttpError, iniciar, conferirToken, buscarFicha, principal, contaPorNome, contaPorEmail, temPerfil, temConteudo, GESTAO_PROJECT_ID } =
  require("./login-gestao").interno;
const { lerChamadas, montarTurma, aulasDaPasta, linksDaAula, nivelBruto, nivelLpg, horarios } = require("./lib/caminho");

const ORIGENS = ["https://freedom-gestao.netlify.app", "https://gestao.freedom.app.br"];
const PODE_TUDO = ["dono", "secretaria"];
const PODE_UMA = ["dono", "secretaria", "professor"];

// ── Leitura da Gestão (REST do Firestore) ────────────────────
const valor = (v) => {
  if (!v || "nullValue" in v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(valor);
  if ("mapValue" in v) return objeto(v.mapValue.fields);
  return null;
};
const objeto = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, valor(v)]));

const consultar = async (token, colecao, campos, filtro) => {
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${GESTAO_PROJECT_ID}/databases/(default)/documents:runQuery`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: colecao }],
      select: { fields: campos.map((fieldPath) => ({ fieldPath })) },
      ...(filtro ? { where: { fieldFilter: { field: { fieldPath: filtro[0] }, op: "EQUAL", value: { stringValue: filtro[1] } } } } : {}),
    } }),
  });
  if (!res.ok) {
    console.error("[sincronizar-turmas]", colecao, res.status);
    throw new HttpError(503, "Não consegui ler os dados da Gestão agora.");
  }
  return (await res.json()).filter((r) => r.document)
    .map((r) => ({ ...objeto(r.document.fields), id: r.document.name.split("/").pop() }));
};

const CAMPOS_TURMA = ["diaSemana", "horario", "agenda", "dataInicio", "professorId", "professorNome", "nivel", "modalidade", "status", "capituloAtual", "historicoNiveis"];

const lerGestao = async (token, turmaId) => {
  const so = turmaId ? ["turmaId", turmaId] : null;
  const [turmas, aulas, matriculas, usuarios] = await Promise.all([
    turmaId ? lerTurma(token, turmaId) : consultar(token, "turmas", CAMPOS_TURMA),
    consultar(token, "aulas", ["turmaId", "data", "sessao", "conteudo", "homework", "observacoes", "lpg", "todosAusentes", "remarcada"], so),
    consultar(token, "matriculas", ["turmaId", "alunoNome", "dataEntrada", "dataSaida"], so),
    consultar(token, "usuarios", ["nome", "email", "role", "ativo", "professorId"]),
  ]);
  return { turmas, aulas, matriculas, usuarios };
};
const lerTurma = async (token, id) => {
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${GESTAO_PROJECT_ID}/databases/(default)/documents/turmas/${encodeURIComponent(id)}`,
    { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return [];
  if (!res.ok) throw new HttpError(503, "Não consegui ler os dados da Gestão agora.");
  return [{ ...objeto((await res.json()).fields), id }];
};

// ── Professor da Gestão -> conta do LPG ──────────────────────
// Mesma ordem do login: vínculo, e-mail, nome. Aqui nada é gravado na
// conta; o vínculo continua sendo criado só quando a pessoa entra.
const acharContas = async (db, auth, usuarios, professorIds, token) => {
  const vinculadas = new Map();
  let pagina;
  do {
    const lista = await auth.listUsers(1000, pagina);
    lista.users.forEach((u) => u.customClaims?.gestaoUid && vinculadas.set(principal(u.customClaims.gestaoUid), u));
    pagina = lista.pageToken;
  } while (pagina);

  const contas = new Map();
  await Promise.all(professorIds.map(async (pid) => {
    const donos = usuarios.filter((u) => u.professorId === pid && u.ativo !== false);
    for (const u of donos) {
      const gid = principal(u.id);
      let conta = vinculadas.get(gid);
      if (!conta) {
        const mesmo = await contaPorEmail(auth, (u.email || "").trim().toLowerCase());
        const dono = mesmo?.customClaims?.gestaoUid;
        if (mesmo && !dono && await temPerfil(db, mesmo.uid) && await temConteudo(db, mesmo.uid)) conta = mesmo;
      }
      if (!conta) conta = await contaPorNome(db, auth, gid, { nome: u.nome }, token, true);
      if (!conta || conta.disabled) continue;
      const perfil = await db.collection("users").doc(conta.uid).get();
      contas.set(pid, { uid: conta.uid, nome: (perfil.exists && perfil.data().name) || conta.displayName || u.nome });
      return;
    }
  }));
  return contas;
};

// ── Aulas do LPG citadas nas chamadas ────────────────────────
const buscarPlanos = async (db, aulas) => {
  const ids = [...new Set(aulas.flatMap(linksDaAula))];
  const planos = new Map();
  await Promise.all(ids.map(async (id) => {
    const snap = await db.collection("plans").doc(id).get();
    if (!snap.exists) return;
    const p = snap.data();
    planos.set(id, {
      id, title: p.title || "Aula do LPG", isQuickLesson: !!p.isQuickLesson, level: p.level, grammarTopic: p.grammarTopic,
      // Imagem em base64 estouraria o limite de 1 MB do documento.
      ...(p.illustrationImage && !p.illustrationImage.startsWith("data:") ? { image: p.illustrationImage } : {}),
    });
  }));
  return planos;
};

// ── Pasta que o professor já tinha feito à mão ───────────────
const assinatura = (dias, hora) => `${[...dias].sort().join()}@${hora}`;
const quando = (t) => {
  const hs = horarios(t);
  return assinatura(new Set(hs.map((h) => h.dia)), hs[0]?.hora);
};
const acharPasta = (existentes, turma, dono, turmasDoDono) => {
  const ja = existentes.find((e) => e.gestaoId === turma.id);
  if (ja) return { pasta: ja };
  const minha = quando(turma);
  const gemeas = turmasDoDono.filter((t) => quando(t) === minha);
  const manuais = existentes.filter((e) => !e.gestaoId && e.ownerId === dono.uid && e.status !== "encerrada"
    && assinatura(e.weekdays || [], e.time) === minha);
  // Só liga quando não há dúvida: uma de cada lado.
  return gemeas.length === 1 && manuais.length === 1 ? { pasta: manuais[0], ligou: true } : { pasta: null };
};

exports.handler = async (event) => {
  const origem = event.headers?.origin || event.headers?.Origin;
  const headers = {
    "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin",
    ...(ORIGENS.includes(origem) ? {
      "Access-Control-Allow-Origin": origem, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST",
    } : {}),
  };
  const responder = (statusCode, body) => ({ statusCode, headers, body: body ? JSON.stringify(body) : "" });
  if (event.httpMethod === "OPTIONS") return responder(204);
  if (event.httpMethod !== "POST") return responder(405, { error: "Método não permitido." });
  let body;
  try { body = JSON.parse(event.body) || {}; } catch { return responder(400, { error: "Pedido inválido." }); }

  try {
    const { db, auth, authGestao } = iniciar();
    const token = body.tokenGestao;
    const { uid } = await conferirToken(authGestao, token, "Sua sessão da Gestão expirou. Entre de novo.");
    const turmaId = typeof body.turmaId === "string" && /^[\w-]{1,80}$/.test(body.turmaId) ? body.turmaId : null;
    if (body.turmaId && !turmaId) return responder(400, { error: "Pedido inválido." });
    await buscarFicha(uid, token, turmaId ? PODE_UMA : PODE_TUDO);

    if (body.listar) {
      if (!turmaId) return responder(400, { error: "Pedido inválido." });
      const pastas = await db.collection("turmas").where("gestaoId", "==", turmaId).limit(1).get();
      return responder(200, { aulas: pastas.empty ? [] : aulasDaPasta(pastas.docs[0].data()) });
    }

    // A sincronização diária só vale depois que o dono fez a primeira.
    if (body.automatica && (await db.collection("turmas").where("criadaPelaGestao", "==", true).limit(1).get()).empty) {
      return responder(200, { gravou: false, turmas: [], feitasAMao: [], aulasLigadas: 0 });
    }

    const agora = Date.now();
    const hoje = new Date(agora - 3 * 3600e3).toISOString().slice(0, 10); // Brasília
    const { turmas, aulas, matriculas, usuarios } = await lerGestao(token, turmaId);
    const planos = await buscarPlanos(db, aulas);
    const existentes = (await db.collection("turmas").get()).docs.map((d) => ({ ...d.data(), id: d.id }));

    // Em andamento, mais as que já têm pasta (para virar trancada/encerrada).
    const alvo = turmas.filter((t) => String(t.status || "").startsWith("ativa") || existentes.some((e) => e.gestaoId === t.id));

    // Turma nova avisada sozinha: para saber se o professor já tinha feito a
    // pasta à mão, é preciso olhar as outras turmas daquele horário.
    let vizinhas = alvo;
    if (turmaId && alvo.length && !existentes.some((e) => e.gestaoId === turmaId)) {
      vizinhas = (await consultar(token, "turmas", CAMPOS_TURMA))
        .filter((t) => String(t.status || "").startsWith("ativa") && quando(t) === quando(alvo[0]));
    }
    const contas = await acharContas(db, auth, usuarios, [...new Set([...alvo, ...vizinhas].map((t) => t.professorId).filter(Boolean))], token);

    const relatorio = [];
    const processar = async (t) => {
      const rotulo = horarios(t).map((h) => `${h.dia} ${h.hora}`).join(", ");
      const linha = { id: t.id, turma: rotulo, professor: t.professorNome, nivel: nivelBruto(t) || null };
      relatorio.push(linha);
      const dono = contas.get(t.professorId);
      if (!dono) { linha.acao = "sem_conta"; return; }
      if (!nivelLpg(nivelBruto(t))) { linha.acao = "sem_nivel"; return; }

      const { pasta, ligou } = acharPasta(existentes, t, dono, vizinhas.filter((o) => contas.get(o.professorId)?.uid === dono.uid));

      const leitura = lerChamadas(t, aulas.filter((a) => a.turmaId === t.id), planos, hoje);
      const alunos = matriculas.filter((m) => m.turmaId === t.id && (m.dataEntrada || "") <= hoje && (!m.dataSaida || m.dataSaida > hoje)).map((m) => m.alunoNome);
      const montar = (existente) => montarTurma({ turma: t, existente, dono, alunos, leitura, agora });

      let r = montar(pasta);
      if (body.gravar === true && r.mudou) {
        const ref = db.collection("turmas").doc(r.turma.id);
        // Relê dentro da transação: o professor pode estar mexendo agora.
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (pasta && !snap.exists) return; // apagada nesse meio-tempo
          const dados = snap.exists ? { ...snap.data(), id: ref.id } : null;
          r = montar(dados);
          if (ligou) tx.set(db.collection("turmas_copia").doc(ref.id), { ...dados, copiadaEm: agora });
          tx.set(ref, r.turma);
        });
      }
      const doAtual = r.turma.slots.filter((s) => s.level === r.turma.level && !s.isExtra);
      const ultima = doAtual.reduce((m, s, i) => (s.taught ? i : m), -1);
      Object.assign(linha, {
        acao: ligou ? "ligada" : pasta ? (r.mudou ? "atualizada" : "igual") : "nova", pasta: r.turma.id,
        lpg: r.turma.level, dadas: doAtual.filter((s) => s.taught && s.gestao !== "antes").length,
        antes: doAtual.filter((s) => s.gestao === "antes").length, total: doAtual.length,
        lacunas: doAtual.filter((s, i) => i < ultima && !s.taught).map((s) => s.curriculumIndex + 1),
        links: r.turma.slots.filter((s) => s.plan?.source === "gestao").length,
        extras: r.turma.slots.filter((s) => s.isExtra && s.gestao).length,
        fora: leitura.foraDaSequencia.length, linksPerdidos: leitura.linksPerdidos.length,
        capitulo: t.capituloAtual || null,
      });
    };
    for (let i = 0; i < alvo.length; i += 10) await Promise.all(alvo.slice(i, i + 10).map(processar));

    // Turma apagada na Gestão: a pasta vira "Encerrada". Não é excluída,
    // porque guarda as aulas e as anotações do professor.
    const apagadas = turmas.length || turmaId
      ? existentes.filter((e) => e.gestaoId && e.status !== "encerrada" && (!turmaId || e.gestaoId === turmaId) && !turmas.some((t) => t.id === e.gestaoId))
      : [];
    for (const e of apagadas) {
      if (body.gravar === true) await db.collection("turmas").doc(e.id).update({ status: "encerrada", updatedAt: agora });
      relatorio.push({ id: e.gestaoId, turma: e.name, professor: e.ownerName, nivel: e.level, acao: "atualizada", pasta: e.id });
    }

    const usadas = new Set(relatorio.map((l) => l.pasta).filter(Boolean));
    return responder(200, {
      gravou: body.gravar === true, turmas: relatorio,
      feitasAMao: turmaId ? [] : existentes.filter((e) => !e.gestaoId && !usadas.has(e.id))
        .map((e) => ({ nome: e.name, professor: e.ownerName, nivel: e.level, status: e.status })),
      aulasLigadas: planos.size,
    });
  } catch (e) {
    if (e instanceof HttpError) return responder(e.status, { error: e.message });
    console.error("[sincronizar-turmas] erro inesperado:", e);
    return responder(500, { error: "Algo deu errado ao sincronizar as turmas." });
  }
};
