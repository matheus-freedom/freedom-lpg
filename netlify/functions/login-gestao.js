// ============================================================
// FREEDOMLPG — Netlify Function: login-gestao
// ------------------------------------------------------------
// Deixa o professor entrar no LPG com o login da Freedom Gestão,
// SEM trocar a conta dele no LPG. Isso importa porque as aulas e as
// turmas ficam presas ao código interno (uid) da conta do LPG: uma
// conta nova começaria vazia.
//
// Como funciona:
//   1. O navegador confere e-mail e senha direto no Firebase da
//      Gestão e recebe um token (um "crachá" assinado pelo Google).
//      A senha nunca passa por este servidor.
//   2. Aqui conferimos o crachá e a ficha da pessoa na Gestão
//      (existe? está ativa? tem função que usa o LPG?).
//   3. Achamos a conta do LPG ligada a essa pessoa e devolvemos um
//      token de entrada para ELA.
//
// O vínculo fica nas "custom claims" da conta do LPG (gestaoUid). Só o
// servidor consegue gravar ali; se ficasse numa coleção do banco,
// dependeríamos das regras do Firestore para ninguém forjar o próprio.
//
// Ações:
//   entrar    já vinculado, mesmo e-mail ou mesmo NOME (sempre numa conta
//             com aulas ou turmas) -> entra direto
//             ninguém ou dúvida -> { status: "precisa_vincular" }
//   vincular  prova que é dono da conta antiga (token dela) e liga
//   criar     professor que nunca usou o LPG
// ============================================================

const { initializeApp, getApps, cert } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

const GESTAO_PROJECT_ID = "freedom-gestao";
const FUNCOES_LIBERADAS = ["dono", "professor"];

// Pessoas com DOIS logins na Gestão (confirmado pelo Matheus em
// 29/12/2026). O segundo login abre a mesma conta do LPG que o principal.
// São os códigos internos dos acessos; não dão entrada a nada.
const LOGIN_PRINCIPAL = {
  vhmN5dK8MJewOVG5GNqlqZ2UKo72: "LXtVjU5Ne2eJ3CXStDmuIFOR1qe2", // Luísa -> Luisa Caser
  z8y2FsISv1Yk5rziEWOK5tm5mEp1: "DpLLF1FK2rNAOgberYyLDX16ayk2", // Matheus -> Matheus Almeida
};

// Conta do LPG sem nome cadastrado: não dá para achar pelo nome, então
// apontamos uma aula dela, e a conta é a de quem criou essa aula.
// Artur: conferido em 29/12/2026 pelas chamadas dele e pelo Matheus.
const AULA_DA_CONTA = {
  AXwHqUXEEJTaWmHy5JVFavE8j5z1: "mxql0cppba4ph4zg2v5", // Artur -> "Active Life: What Are You Doing Today?"
};

// Nome completo de quem está só com o primeiro nome na Gestão e tem aulas
// assinadas como "Freedom Teacher" (pedido do Matheus, 29/12/2026).
const NOME_COMPLETO = {
  AXwHqUXEEJTaWmHy5JVFavE8j5z1: "Artur Moreto",
};
const principal = (uid) => LOGIN_PRINCIPAL[uid] || uid;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const iniciar = () => {
  const apps = getApps();
  const lpg = apps.find((a) => a.name === "[DEFAULT]") || initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n"),
    }),
  });
  // Para CONFERIR um token da Gestão basta o nome do projeto: a
  // assinatura é verificada com as chaves públicas do Google. Assim o
  // LPG não guarda nenhuma chave com poder sobre a Gestão.
  const gestao = apps.find((a) => a.name === "gestao") ||
    initializeApp({ projectId: GESTAO_PROJECT_ID }, "gestao");
  return { db: getFirestore(lpg), auth: getAuth(lpg), authGestao: getAuth(gestao) };
};

const conferirToken = async (auth, token, mensagem) => {
  if (typeof token !== "string" || !token) throw new HttpError(401, mensagem);
  try {
    return await auth.verifyIdToken(token);
  } catch (e) {
    console.error("[login-gestao] token recusado:", e?.code || e?.message);
    throw new HttpError(401, mensagem);
  }
};

// Lê a ficha em usuarios/{uid} usando o token da PRÓPRIA pessoa: valem
// as regras do Firestore da Gestão, sem acesso especial.
const buscarFicha = async (uid, token) => {
  const url = `https://firestore.googleapis.com/v1/projects/${GESTAO_PROJECT_ID}/databases/(default)/documents/usuarios/${encodeURIComponent(uid)}`;
  let res;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new HttpError(503, "Não consegui falar com a Gestão agora. Tente de novo em instantes.");
  }
  if (res.status === 404 || res.status === 403) {
    throw new HttpError(403, "Seu acesso à Gestão não está liberado. Fale com a coordenação da Freedom.");
  }
  if (!res.ok) {
    console.error("[login-gestao] ficha: status inesperado", res.status);
    throw new HttpError(503, "Não consegui falar com a Gestão agora. Tente de novo em instantes.");
  }
  const f = (await res.json()).fields || {};
  const ficha = {
    nome: (f.nome?.stringValue || "").trim(),
    // O e-mail vem da FICHA, que só o dono altera. O e-mail do token não
    // serve: a própria pessoa pode trocá-lo no Firebase e, com isso,
    // apontar para a conta de outro professor.
    email: (f.email?.stringValue || "").trim().toLowerCase(),
    role: f.role?.stringValue || "",
    ativo: f.ativo?.booleanValue !== false,
  };
  if (!ficha.ativo) throw new HttpError(403, "Seu acesso está suspenso. Fale com a coordenação da Freedom.");
  if (!FUNCOES_LIBERADAS.includes(ficha.role)) throw new HttpError(403, "Sua função na Gestão não inclui o LPG. Fale com a coordenação da Freedom.");
  return ficha;
};

const contaVinculada = async (auth, gestaoUid) => {
  let pagina;
  do {
    const lista = await auth.listUsers(1000, pagina);
    const achou = lista.users.find((u) => u.customClaims?.gestaoUid && principal(u.customClaims.gestaoUid) === gestaoUid);
    if (achou) return achou;
    pagina = lista.pageToken;
  } while (pagina);
  return null;
};

const contaPorEmail = async (auth, email) => {
  if (!email) return null;
  try {
    return await auth.getUserByEmail(email);
  } catch (e) {
    if (e?.code === "auth/user-not-found") return null;
    throw e;
  }
};

// Existem contas "fantasma" no LPG: o login foi criado, mas o cadastro
// não terminou (sem perfil, sem aulas). Caso real de 29/12/2026: o
// e-mail do professor na Gestão batia com uma dessas, e as aulas dele
// estavam em outra conta. Por isso o e-mail igual não basta.
const temPerfil = async (db, uid) => (await db.collection("users").doc(uid).get()).exists;
const temConteudo = async (db, uid) => {
  const [aulas, turmas] = await Promise.all([
    db.collection("plans").where("userId", "==", uid).limit(1).get(),
    db.collection("turmas").where("ownerId", "==", uid).limit(1).get(),
  ]);
  return !aulas.empty || !turmas.empty;
};

// ─── Achar a conta pelo nome ─────────────────────────────────────────
// Os e-mails da Gestão são fictícios (nome@freedom.com) e muitos
// professores não lembram o do LPG, então o nome é o que liga as duas.
// Na dúvida a função NÃO escolhe: abrir a conta de outra pessoa é pior
// do que fazer uma pergunta.

const LIGACOES = ["de", "da", "do", "das", "dos", "e"];
const palavras = (nome) => (nome || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .split(/[^a-z0-9]+/).filter((p) => p && !LIGACOES.includes(p));

// Quantas palavras dois nomes têm em comum; 0 = não podem ser a mesma
// pessoa. O primeiro nome precisa ser igual e o nome mais curto precisa
// caber no mais longo: "Laura" x "Laura Matos" = 1, "Lorena G." x
// "Lorena Gomes" = 2, "Luisa Caser" x "Luisa Souza" = 0.
const forca = (a, b) => {
  const [curto, longo] = [palavras(a), palavras(b)].sort((x, y) => x.length - y.length);
  if (!curto.length || curto[0] !== longo[0]) return 0;
  const resto = longo.slice(1);
  for (const p of curto.slice(1)) {
    const i = resto.findIndex((q) => q === p || (p.length === 1 && q.startsWith(p)) || (q.length === 1 && p.startsWith(q)));
    if (i < 0) return 0;
    resto.splice(i, 1);
  }
  return curto.length;
};

// Nomes de toda a equipe, para não dar a conta da "Luisa Caser" à outra
// "Luísa". Lido com o token da própria pessoa, como a ficha.
const buscarEquipe = async (token) => {
  const url = `https://firestore.googleapis.com/v1/projects/${GESTAO_PROJECT_ID}/databases/(default)/documents/usuarios?pageSize=300&mask.fieldPaths=nome`;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) { console.error("[login-gestao] equipe: status", res.status); return null; }
    return ((await res.json()).documents || []).map((d) => ({
      uid: d.name.split("/").pop(), nome: d.fields?.nome?.stringValue || "",
    }));
  } catch (e) {
    console.error("[login-gestao] equipe:", e?.message);
    return null;
  }
};

const contaPorNome = async (db, auth, gestaoUid, ficha, token) => {
  const equipe = await buscarEquipe(token);
  if (!equipe) return null; // sem a lista não dá para descartar xarás

  // Num segundo login, vale o nome completo do login principal.
  const meuNome = equipe.find((o) => o.uid === gestaoUid)?.nome || ficha.nome;

  const candidatas = [];
  for (const d of (await db.collection("users").get()).docs) {
    const nome = d.data().name || "";
    const minha = forca(meuNome, nome);
    if (!minha) continue;
    if (equipe.some((o) => principal(o.uid) !== gestaoUid && forca(o.nome, nome) >= minha)) continue;
    const [aulas, turmas] = await Promise.all([
      db.collection("plans").where("userId", "==", d.id).count().get(),
      db.collection("turmas").where("ownerId", "==", d.id).count().get(),
    ]);
    const uso = aulas.data().count + turmas.data().count;
    if (uso) candidatas.push({ uid: d.id, nome, minha, uso });
  }
  // "Letícia" casando com "Letícia Viana" e "Letícia Souza": não escolhe.
  if (candidatas.some((a) => candidatas.some((b) => !forca(a.nome, b.nome)))) return null;

  // Mesma pessoa com mais de uma conta: fica a mais usada.
  candidatas.sort((a, b) => b.minha - a.minha || b.uso - a.uso);
  for (const c of candidatas) {
    const conta = await auth.getUser(c.uid).catch(() => null);
    const dono = conta?.customClaims?.gestaoUid;
    if (conta && !conta.disabled && (!dono || principal(dono) === gestaoUid)) {
      console.log(`[login-gestao] ligado pelo nome: ${ficha.nome} -> ${c.nome} (${c.uso} aulas/turmas, ${candidatas.length} conta(s))`);
      // O menu do LPG mostra o displayName; sem ele apareceria "Teacher".
      if (!conta.displayName) await auth.updateUser(c.uid, { displayName: c.nome });
      return conta;
    }
  }
  return null;
};

// Cada pessoa da Gestão fica ligada a UMA conta: ao mudar de conta, o
// vínculo antigo é desfeito (a conta antiga não é apagada).
const vincularConta = async (auth, conta, gestaoUid, anterior) => {
  const atual = conta.customClaims?.gestaoUid;
  if (atual && principal(atual) !== gestaoUid) {
    throw new HttpError(409, "Esta conta do LPG já está ligada a outra pessoa. Fale com a coordenação da Freedom.");
  }
  if (anterior && anterior.uid !== conta.uid) {
    const { gestaoUid: _, ...resto } = anterior.customClaims || {};
    await auth.setCustomUserClaims(anterior.uid, resto);
  }
  await auth.setCustomUserClaims(conta.uid, { ...(conta.customClaims || {}), gestaoUid });
};

const criarPerfil = async (db, uid, ficha) => {
  const nome = ficha.nome || "Teacher";
  await db.collection("users").doc(uid).set({
    id: uid, name: nome, email: ficha.email,
    username: await usernameLivre(db, ficha.email.split("@")[0] || nome),
    photo: null, role: "teacher", createdAt: new Date().toISOString(),
  });
};

const contaIndicada = async (db, auth, gestaoUid, ficha) => {
  const aulaId = AULA_DA_CONTA[gestaoUid];
  if (!aulaId) return null;
  const aula = await db.collection("plans").doc(aulaId).get();
  const uid = aula.exists && aula.data().userId;
  const conta = uid && await auth.getUser(uid).catch(() => null);
  const dono = conta?.customClaims?.gestaoUid;
  if (!conta || conta.disabled || (dono && principal(dono) !== gestaoUid)) return null;

  const perfil = await db.collection("users").doc(uid).get();
  // Trava: se a conta for de administrador, ninguém entra nela por aqui.
  if (perfil.exists && perfil.data().role === "admin") {
    console.error("[login-gestao] conta indicada é admin; não liguei:", ficha.nome);
    return null;
  }
  // Completa o cadastro, para as próximas aulas saírem com o nome.
  if (!perfil.exists) await criarPerfil(db, uid, ficha);
  else if (!perfil.data().name) await db.collection("users").doc(uid).update({ name: ficha.nome });
  if (!conta.displayName) await auth.updateUser(uid, { displayName: ficha.nome });
  return conta;
};

// O dono da escola na Gestão abre a conta de administrador do LPG, sem
// precisar lembrar o e-mail dela. Só quando existe UMA conta admin: com
// duas ou mais, ninguém é escolhido e a tela pergunta.
const contaDoDono = async (db, auth, gestaoUid, ficha) => {
  if (ficha.role !== "dono") return null;
  const admins = (await db.collection("users").where("role", "==", "admin").limit(2).get()).docs;
  if (admins.length !== 1) {
    console.log(`[login-gestao] dono: ${admins.length === 0 ? "nenhuma conta" : "mais de uma conta"} admin no LPG`);
    return null;
  }
  const conta = await auth.getUser(admins[0].ref.id).catch(() => null);
  const dono = conta?.customClaims?.gestaoUid;
  if (!conta || conta.disabled || (dono && principal(dono) !== gestaoUid)) return null;
  return conta;
};

// Põe o nome completo no perfil e assina as aulas antigas da conta. Só
// mexe nas que estão como "Freedom Teacher" e só no campo authorName. Se
// falhar, a pessoa entra do mesmo jeito e a próxima entrada tenta de novo.
const corrigirAssinatura = async (db, auth, gestaoUid, conta) => {
  const nome = NOME_COMPLETO[gestaoUid];
  if (!nome) return;
  try {
    const ref = db.collection("users").doc(conta.uid);
    const perfil = (await ref.get()).data();
    if (!perfil) return;
    // Se a própria pessoa já escreveu outro nome no perfil, vale o dela.
    const atual = (perfil.name || "").trim();
    const final = !atual || nome.startsWith(`${atual} `) ? nome : atual;
    if (final !== atual) await ref.update({ name: final });
    if (conta.displayName !== final) await auth.updateUser(conta.uid, { displayName: final });

    // Mesmo formato que o LPG usa ao salvar uma aula nova.
    const assinatura = perfil.username ? `${final} · ${perfil.username}` : final;
    const aulas = await db.collection("plans")
      .where("userId", "==", conta.uid).where("authorName", "==", "Freedom Teacher").limit(400).get();
    if (aulas.empty) return;
    const lote = db.batch();
    aulas.docs.forEach((d) => lote.update(d.ref, { authorName: assinatura }));
    await lote.commit();
    console.log(`[login-gestao] ${aulas.docs.length} aula(s) assinadas como ${assinatura}`);
  } catch (e) {
    console.error("[login-gestao] assinatura:", e?.message);
  }
};

// ─── Mutirão: aulas antigas assinadas como "Freedom Teacher" ─────────
// Cada aula recebe a assinatura mais recente que o DONO DELA já usa nas
// outras aulas da mesma conta. Conta sem nenhuma aula assinada fica como
// está (as 5 não identificadas; decisão do Matheus, 29/12/2026).
//
// Roda quando o Matheus entra, para não esperar cada professor sair e
// entrar de novo: muitos estão conectados há meses.
const QUEM_DISPARA_MUTIRAO = "DpLLF1FK2rNAOgberYyLDX16ayk2"; // Matheus Almeida
const GENERICOS = ["", "Freedom Teacher", "Teacher", "Administrador"];

const assinarAulasAntigas = async (db, auth, gestaoUid) => {
  if (gestaoUid !== QUEM_DISPARA_MUTIRAO) return;
  try {
    // Contas que nunca tiveram nome (Artur): achadas por uma aula delas.
    for (const pessoa of Object.keys(NOME_COMPLETO)) {
      const aula = await db.collection("plans").doc(AULA_DA_CONTA[pessoa] || "-").get();
      const conta = aula.exists && await auth.getUser(aula.data().userId).catch(() => null);
      if (conta && conta.customClaims?.gestaoUid === pessoa) await corrigirAssinatura(db, auth, pessoa, conta);
    }

    const semNome = await db.collection("plans").where("authorName", "==", "Freedom Teacher").select("userId").get();
    const porDono = {};
    semNome.docs.forEach((d) => {
      const dono = d.data().userId;
      if (dono) (porDono[dono] = porDono[dono] || []).push(d.ref);
    });
    let total = 0;
    for (const [dono, refs] of Object.entries(porDono)) {
      const dele = await db.collection("plans").where("userId", "==", dono).select("authorName", "createdAt").get();
      const assinada = dele.docs.map((d) => d.data())
        .filter((a) => !GENERICOS.includes((a.authorName || "").trim()))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
      if (!assinada) continue;
      for (let i = 0; i < refs.length; i += 400) {
        const lote = db.batch();
        refs.slice(i, i + 400).forEach((ref) => lote.update(ref, { authorName: assinada.authorName }));
        await lote.commit();
      }
      total += refs.length;
      console.log(`[login-gestao] mutirão: ${refs.length} aula(s) -> ${assinada.authorName}`);
    }
    if (total) console.log(`[login-gestao] mutirão: ${total} de ${semNome.docs.length} assinadas`);
  } catch (e) {
    console.error("[login-gestao] mutirão:", e?.message);
  }
};

const entrarNaConta = async (auth, conta) => {
  if (conta.disabled) throw new HttpError(403, "Sua conta do LPG está desativada. Fale com a coordenação da Freedom.");
  return { status: "ok", token: await auth.createCustomToken(conta.uid) };
};

const usernameLivre = async (db, base) => {
  const raiz = "@" + (base.toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 25) || "teacher");
  for (let i = 1; i < 50; i++) {
    const tentativa = i === 1 ? raiz : `${raiz}${i}`;
    const snap = await db.collection("users").where("username", "==", tentativa).limit(1).get();
    if (snap.empty) return tentativa;
  }
  return `${raiz}${Date.now()}`;
};

exports.handler = async (event) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  const responder = (statusCode, body) => ({ statusCode, headers, body: JSON.stringify(body) });

  if (event.httpMethod !== "POST") return responder(405, { error: "Método não permitido." });
  let body;
  try { body = JSON.parse(event.body) || {}; } catch { return responder(400, { error: "Pedido inválido." }); }

  try {
    const { db, auth, authGestao } = iniciar();
    const { uid } = await conferirToken(authGestao, body.tokenGestao, "Sua sessão da Gestão expirou. Entre de novo.");
    // A ficha conferida é a do login usado (ativo? função?); o vínculo é
    // sempre o do login principal da pessoa.
    const ficha = await buscarFicha(uid, body.tokenGestao);
    const gestaoUid = principal(uid);

    // Vale para as três ações: quem já tem vínculo entra na conta dele.
    // Vínculo com conta fantasma não conta: a pessoa escolhe de novo.
    const ligada = await contaVinculada(auth, gestaoUid);
    // (Conta sem perfil mas COM aulas é real: há professor que nunca pôs o nome.)
    if (ligada && (await temPerfil(db, ligada.uid) || await temConteudo(db, ligada.uid))) {
      await corrigirAssinatura(db, auth, gestaoUid, ligada);
      await assinarAulasAntigas(db, auth, gestaoUid);
      return responder(200, await entrarNaConta(auth, ligada));
    }

    if (body.action === "vincular") {
      const { uid: uidLpg } = await conferirToken(auth, body.tokenLpg, "Não consegui confirmar sua conta antiga do LPG. Tente de novo.");
      const conta = await auth.getUser(uidLpg);
      if (!(await temPerfil(db, uidLpg)) && !(await temConteudo(db, uidLpg))) {
        throw new HttpError(409, "Essa conta do LPG está vazia, sem aulas nem turmas. Você deve ter outra: tente outro e-mail.");
      }
      await vincularConta(auth, conta, gestaoUid, ligada);
      return responder(200, await entrarNaConta(auth, conta));
    }

    if (body.action === "entrar") {
      const admin = await contaDoDono(db, auth, gestaoUid, ficha);
      if (admin) {
        await vincularConta(auth, admin, gestaoUid, ligada);
        return responder(200, await entrarNaConta(auth, admin));
      }
    }

    const mesmoEmail = await contaPorEmail(auth, ficha.email);

    if (body.action === "entrar") {
      if (mesmoEmail && await temPerfil(db, mesmoEmail.uid) && await temConteudo(db, mesmoEmail.uid)) {
        await vincularConta(auth, mesmoEmail, gestaoUid, ligada);
        return responder(200, await entrarNaConta(auth, mesmoEmail));
      }
      const mesmoNome = await contaIndicada(db, auth, gestaoUid, ficha)
        || await contaPorNome(db, auth, gestaoUid, ficha, body.tokenGestao);
      if (mesmoNome) {
        await vincularConta(auth, mesmoNome, gestaoUid, ligada);
        await corrigirAssinatura(db, auth, gestaoUid, mesmoNome);
        await assinarAulasAntigas(db, auth, gestaoUid);
        return responder(200, await entrarNaConta(auth, mesmoNome));
      }
      return responder(200, { status: "precisa_vincular", nome: ficha.nome });
    }

    if (body.action === "criar") {
      // O e-mail já tem uma conta vazia no LPG: aproveitamos essa mesma.
      if (mesmoEmail) {
        if (!(await temPerfil(db, mesmoEmail.uid))) {
          await criarPerfil(db, mesmoEmail.uid, ficha);
          await auth.updateUser(mesmoEmail.uid, { displayName: ficha.nome || "Teacher" });
        }
        await vincularConta(auth, mesmoEmail, gestaoUid, ligada);
        return responder(200, await entrarNaConta(auth, mesmoEmail));
      }
      const conta = await auth.createUser({ email: ficha.email || undefined, displayName: ficha.nome || "Teacher" });
      try {
        await criarPerfil(db, conta.uid, ficha);
        await vincularConta(auth, conta, gestaoUid, ligada);
      } catch (e) {
        // Sem perfil ou sem vínculo a conta ficaria pela metade.
        await db.collection("users").doc(conta.uid).delete().catch(() => {});
        await auth.deleteUser(conta.uid).catch(() => {});
        throw e;
      }
      return responder(200, await entrarNaConta(auth, conta));
    }
    return responder(400, { error: "Pedido inválido." });
  } catch (e) {
    if (e instanceof HttpError) return responder(e.status, { error: e.message });
    console.error("[login-gestao] erro inesperado:", e);
    return responder(500, { error: "Algo deu errado ao entrar. Tente de novo em instantes." });
  }
};
