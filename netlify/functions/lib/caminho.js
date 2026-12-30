// ============================================================
// Turma da Gestão -> pasta em "Minhas Turmas". Só cálculo, sem banco.
//
// Quem é dono de quê:
//   - Gestão: dias, horário, nível, professor, alunos e o que foi
//     DADO (a chamada). A cada sincronização isso é refeito.
//   - Professor no LPG: aulas escolhidas, anotações, aulas extras, nome
//     da pasta. Nunca é apagado nem trocado daqui.
// Tudo que vem da chamada leva a marca `gestao` no quadradinho; é por ela
// que uma chamada corrigida ou desfeita também se corrige no caminho.
// ============================================================
const CURRICULO = require("./curriculo");

const NIVEIS = ["A1", "A2", "B1", "B2", "C1"];
const DIAS = { Seg: "seg", Ter: "ter", Qua: "qua", Qui: "qui", Sex: "sex", "Sáb": "sab", Sab: "sab", Dom: "dom" };
const ORDEM = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
const CURTO = { seg: "Seg", ter: "Ter", qua: "Qua", qui: "Qui", sex: "Sex", sab: "Sáb", dom: "Dom" };
const MODALIDADE = { individual: "VIP", dupla: "Dupla", grupo: "Grupo" };
const MAX_ALUNOS = { individual: 1, dupla: 2, grupo: 5 };

const limpar = (o) => JSON.parse(JSON.stringify(o));

// ── Tema da chamada -> posição no currículo ──────────────────
const VAZIAS = ["verb", "verbo", "the", "a", "and", "e", "vs"];
const IGUAIS = {
  presente: "present", passado: "past", simples: "simple", continuos: "continuous", continuo: "continuous",
  comparativos: "comparatives", superlativos: "superlatives", possessivos: "possessives",
};
const chave = (t) => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/\([^)]*\)/g, " ").replace(/&/g, " and ").split(/[^a-z0-9]+/)
  .filter((p) => p && !VAZIAS.includes(p)).map((p) => IGUAIS[p] || p).sort().join(" ");

const INDICE = Object.fromEntries(NIVEIS.map((n) => {
  const exato = new Map(), livre = new Map();
  CURRICULO[n].forEach((par, i) => par.forEach((t) => {
    if (!exato.has(t)) exato.set(t, i);
    const k = chave(t);
    // Dois temas com a mesma chave ("In, On, At (tempo)" e "(lugar)"):
    // sem o texto exato não dá para saber qual, então nenhum.
    if (livre.has(k) && livre.get(k) !== i) livre.set(k, -1); else livre.set(k, i);
  }));
  return [n, { exato, livre }];
}));
const posicao = (nivel, tema) => {
  const t = (tema || "").trim();
  if (!t) return -1;
  const { exato, livre } = INDICE[nivel];
  return exato.get(t) ?? livre.get(chave(t)) ?? -1;
};
const posicaoDaAula = (plano) => {
  if (!NIVEIS.includes(plano.level)) return null;
  const indice = posicao(plano.level, plano.grammarTopic);
  return indice < 0 ? null : { nivel: plano.level, indice };
};

// ── Links do LPG escritos na chamada ─────────────────────────
const LINK = /(?:freedomlpg\.netlify|lpg\.freedom)\.app(?:\.br)?\/?#?\/?(?:lesson|classroom|worksheet)\/([a-z0-9-]{8,60})/gi;
// Vem primeiro a aula reconhecida pela própria Gestão (campo `lpg`); o
// link colado no texto continua valendo para as chamadas antigas.
const linksDaAula = (a) => [...new Set([
  ...(/^[a-z0-9-]{8,60}$/i.test(a.lpg?.id || "") ? [a.lpg.id] : []),
  ...[a.conteudo, a.homework, a.observacoes].flatMap((t) => [...(t || "").matchAll(LINK)].map((m) => m[1])),
])];
const semLinks = (t) => (t || "").replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();

// ── Dados da turma ───────────────────────────────────────────
const nivelBruto = (t, data) => {
  const hist = [...(t.historicoNiveis || [])].sort((a, b) => (a.ate || "").localeCompare(b.ate || ""));
  const p = data && hist.find((h) => data <= h.ate);
  return ((p ? p.nivel : t.nivel) || "").trim();
};
// O LPG não tem caminho para A0 nem Kids: eles usam o do A1.
const nivelLpg = (bruto) => {
  const n = bruto.toUpperCase();
  return NIVEIS.includes(n) ? n : n === "A0" || n === "KIDS" ? "A1" : null;
};

const horarios = (t) => {
  const itens = t.agenda?.length
    ? t.agenda.map((i) => ({ dia: DIAS[i.dia], hora: i.hora }))
    : (t.diaSemana || "").split("/").map((d) => ({ dia: DIAS[d.trim()], hora: t.horario }));
  return itens.filter((i) => i.dia).sort((a, b) => ORDEM.indexOf(a.dia) - ORDEM.indexOf(b.dia) || (a.hora || "").localeCompare(b.hora || ""));
};
const horaCurta = (h) => { const [a, m] = (h || "").split(":"); return a ? `${parseInt(a, 10)}h${m && m !== "00" ? m : ""}` : ""; };

// Só o primeiro nome; com dois iguais na turma, entra a inicial do último.
const nomesCurtos = (nomes) => {
  const partes = nomes.map((n) => (n || "").trim().split(/\s+/).filter(Boolean)).filter((p) => p.length);
  const primeiro = (p) => p[0][0].toUpperCase() + p[0].slice(1).toLowerCase();
  const igual = (a, b) => primeiro(a).localeCompare(primeiro(b), "pt", { sensitivity: "base" }) === 0;
  return partes.map((p) => (partes.filter((q) => igual(p, q)).length > 1 && p.length > 1
    ? `${primeiro(p)} ${p[p.length - 1][0].toUpperCase()}.` : primeiro(p)))
    .sort((a, b) => a.localeCompare(b, "pt"));
};

const dadosDaTurma = (t, alunos) => {
  const nAlunos = alunos.length;
  const hs = horarios(t);
  const weekdays = [...new Set(hs.map((h) => h.dia))];
  const horas = [...new Set(hs.map((h) => h.hora))];
  const mesmaHora = horas.length <= 1;
  const time = hs[0]?.hora || t.horario || "";
  // Horário diferente em cada dia não cabe no nome automático do LPG.
  const nome = mesmaHora
    ? [weekdays.map((d) => CURTO[d]).join("/"), horaCurta(time)].filter(Boolean).join(" - ") || "Nova turma"
    : hs.map((h) => `${CURTO[h.dia]} ${horaCurta(h.hora)}`).join(" / ");
  return {
    weekdays, time, nome, autoName: mesmaHora, alunos: nomesCurtos(alunos), modalidade: MODALIDADE[t.modalidade],
    studentCount: Math.min(5, Math.max(1, nAlunos || MAX_ALUNOS[t.modalidade] || 1)),
    status: String(t.status || "").startsWith("ativa") ? "ativa" : t.status === "encerrada" ? "encerrada" : "trancada",
    startDate: t.dataInicio || undefined,
  };
};

// ── O que as chamadas dizem que foi dado ─────────────────────
// planos: Map(id da aula no LPG -> resumo) já conferidos no banco.
const lerChamadas = (t, aulas, planos, hoje) => {
  const dado = {}; // nível -> Map(posição -> { aula, data, plan })
  const extras = [], foraDaSequencia = [], linksPerdidos = [], usados = new Set(), citadas = new Map();
  const atual = nivelLpg(nivelBruto(t));
  const ordenadas = aulas
    .filter((a) => a.data <= hoje && !a.todosAusentes && !a.remarcada)
    .sort((a, b) => a.data.localeCompare(b.data) || (a.sessao || 1) - (b.sessao || 1));
  let anterior = null;
  for (const a of ordenadas) {
    const nivel = nivelLpg(nivelBruto(t, a.data)) || atual;
    const tema = semLinks(a.conteudo);
    linksDaAula(a).forEach((id) => citadas.has(id) || citadas.set(id, { aula: a.id, data: a.data }));
    const links = linksDaAula(a).filter((id) => {
      if (!planos.has(id)) { linksPerdidos.push(id); return false; }
      return !usados.has(id);
    });
    let i = posicao(nivel, tema);
    // O professor colou só o link: vale o tema da própria aula do LPG.
    if (i < 0 && links.length) i = posicao(nivel, planos.get(links[0]).grammarTopic);
    let resto = links;
    if (i >= 0) {
      const mapa = (dado[nivel] = dado[nivel] || new Map());
      if (!mapa.has(i)) mapa.set(i, { aula: a.id, data: a.data });
      const d = mapa.get(i);
      if (!d.plan && links.length) { d.plan = planos.get(links[0]); usados.add(links[0]); resto = links.slice(1); }
      anterior = { nivel, i };
    } else if (tema && !links.length) foraDaSequencia.push(tema);
    for (const id of resto) {
      const plan = planos.get(id);
      usados.add(id);
      extras.push({
        id: `gx_${a.id}_${id}`.replace(/[^\w-]/g, ""), nivel, aula: a.id, data: a.data, plan,
        tema: (i >= 0 ? CURRICULO[nivel][i][0] : tema || plan.grammarTopic || plan.title).slice(0, 90),
        curriculumIndex: i >= 0 ? i : null,
        depoisDe: anterior && anterior.nivel === nivel ? anterior.i : -1,
      });
    }
  }
  return { dado, extras, foraDaSequencia, linksPerdidos, citadas };
};

// ── Aplicar no caminho ───────────────────────────────────────
const caminhoVazio = (turmaId, nivel) => CURRICULO[nivel].map(([tema], i) => ({
  id: `g_${turmaId}_${nivel}_${i}`.replace(/[^\w-]/g, ""), level: nivel, grammarTopic: tema, curriculumIndex: i,
}));

const tirarMarca = (s) => {
  delete s.taught; delete s.taughtAt; delete s.outsideLpg; delete s.gestao;
  if (s.plan?.source === "gestao") delete s.plan;
};
const porPlano = (s, plan, agora, ocupados) => {
  if (s.plan && s.plan.source !== "gestao") return; // aula escolhida pelo professor
  if (!plan) { delete s.plan; return; }
  if (ocupados.has(plan.id)) return;
  s.plan = { ...plan, source: "gestao", addedAt: s.plan?.id === plan.id ? s.plan.addedAt : agora };
};

const montarCaminho = ({ turma, existente, leitura, agora }) => {
  const criada = !existente || existente.criadaPelaGestao;
  const bruto = nivelBruto(turma);
  const atual = nivelLpg(bruto);
  const niveisAntes = existente ? (existente.levels?.length ? existente.levels : [existente.level]) : [];
  const levels = NIVEIS.filter((n) => niveisAntes.includes(n) || n === atual || leitura.dado[n]?.size || leitura.extras.some((x) => x.nivel === n));

  const antigos = limpar(existente?.slots || []).map((s) => (s.level ? s : { ...s, level: niveisAntes[0] }));
  // Aulas que o professor já pôs em algum quadradinho não entram de novo.
  const ocupados = new Set(antigos.filter((s) => s.plan && s.plan.source !== "gestao").map((s) => s.plan.id));

  const slots = levels.flatMap((nivel) => {
    const doNivel = antigos.filter((s) => s.level === nivel);
    const lista = doNivel.length ? doNivel : caminhoVazio(turma.id, nivel);
    const dado = leitura.dado[nivel] || new Map();

    // Turma que chegou na Gestão no meio do nível: os temas de antes da
    // primeira chamada contam como dados, sem data, igual ao "em que tema
    // a turma está?" de quando se cria a pasta à mão. Em pasta feita pelo
    // professor vale o que ele marcou; em A0 e Kids não há sequência.
    const cap = nivel === atual ? Number((turma.capituloAtual || "").match(/^(\d+)\./)?.[1] || 0) - 1 : -1;
    const antesDe = !criada || nivelLpg(bruto) !== bruto.toUpperCase() ? 0 : dado.size ? Math.min(...dado.keys()) : Math.max(0, cap);

    for (const s of lista) {
      if (s.isExtra) {
        // Aula extra do professor: é dada quando a chamada cita a aula dela.
        if (s.id.startsWith("gx_") || !s.plan) continue;
        const c = leitura.citadas.get(s.plan.id);
        if (s.gestao && s.gestao !== c?.aula) tirarMarca(s);
        if (c && !s.taught) Object.assign(s, { taught: true, gestao: c.aula });
        if (c && (s.gestao || !s.taughtAt)) s.taughtAt = c.data;
        continue;
      }
      const d = dado.get(s.curriculumIndex);
      const marca = d ? d.aula : s.curriculumIndex !== null && s.curriculumIndex < antesDe ? "antes" : null;
      if (s.gestao && s.gestao !== marca) tirarMarca(s);
      if (!marca) continue;
      if (!s.taught) { s.taught = true; s.gestao = marca; }
      if (d) {
        if (s.gestao || !s.taughtAt) s.taughtAt = d.data;
        porPlano(s, d.plan, agora, ocupados);
      }
      if (s.plan) delete s.outsideLpg; else s.outsideLpg = true;
    }

    const extras = leitura.extras.filter((x) => x.nivel === nivel && !ocupados.has(x.plan.id));
    const ids = new Set(extras.map((x) => x.id));
    const final = lista.filter((s) => !(s.id.startsWith("gx_") && !ids.has(s.id) && !s.note && (!s.plan || s.plan.source === "gestao")));
    for (const x of extras) {
      if (final.some((s) => s.id === x.id)) continue;
      const novo = {
        id: x.id, level: nivel, grammarTopic: x.tema, curriculumIndex: x.curriculumIndex, isExtra: true,
        taught: true, taughtAt: x.data, gestao: x.aula, plan: { ...x.plan, source: "gestao", addedAt: agora },
      };
      let p = final.findIndex((s) => !s.isExtra && s.curriculumIndex === x.depoisDe) + 1;
      while (p > 0 && final[p]?.isExtra) p++;
      final.splice(p, 0, novo);
    }
    return final;
  });
  // Professor que já iniciou o próximo nível no LPG continua nele; a
  // Gestão só manda no nível quando ELA muda.
  const level = existente && existente.nivelDaGestao === bruto ? existente.level : atual;
  return { level, levels, slots, nivelDaGestao: bruto };
};

const montarTurma = ({ turma, existente, dono, alunos, leitura, agora }) => {
  const { nome, autoName, startDate, ...info } = dadosDaTurma(turma, alunos);
  const caminho = montarCaminho({ turma, existente, leitura, agora });
  const bruto = nivelBruto(turma);
  const base = existente ? limpar(existente) : {
    id: `g_${turma.id}`, criadaPelaGestao: true, startDate, createdAt: agora, name: nome, autoName, nomeDaGestao: nome,
    notes: nivelLpg(bruto) === bruto.toUpperCase() ? undefined
      : `Na Gestão esta turma é ${bruto}. O LPG não tem caminho próprio para esse nível, então a pasta usa o do A1.`,
  };
  // O nome acompanha a Gestão até o professor escolher outro.
  const mudaNome = base.autoName || base.name === base.nomeDaGestao;
  const nova = limpar({
    ...base, ...info, ...caminho, gestaoId: turma.id, ownerId: dono.uid, ownerName: dono.nome,
    ...(mudaNome ? { name: nome, autoName, nomeDaGestao: nome } : {}),
  });
  const igual = existente && estavel(limpar({ ...existente, updatedAt: 0 })) === estavel({ ...nova, updatedAt: 0 });
  return { turma: { ...nova, updatedAt: igual ? existente.updatedAt : agora }, mudou: !igual };
};
// ── Aulas que o professor pôs na turma, para a chamada da Gestão ─────
// `tema` sai em português, igual à lista da chamada.
const aulasDaPasta = (pasta) => (pasta.slots || []).filter((s) => s.plan).map((s) => {
  const nivel = s.level || pasta.level;
  const par = s.curriculumIndex != null && CURRICULO[nivel]?.[s.curriculumIndex];
  return {
    id: s.plan.id, titulo: s.plan.title, nivel, tema: par ? par[1] : s.grammarTopic,
    dada: !!s.taught, data: s.taughtAt || null, aula: s.gestao || null,
  };
});

// Compara sem depender da ordem dos campos (o Firestore devolve em outra).
const estavel = (v) => Array.isArray(v) ? `[${v.map(estavel).join()}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${k}:${estavel(v[k])}`).join()}}` : JSON.stringify(v);

module.exports = { posicaoDaAula, nivelBruto, nivelLpg, horarios, dadosDaTurma, linksDaAula, lerChamadas, montarTurma, aulasDaPasta, posicao, semLinks };
