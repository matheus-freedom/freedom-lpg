// ============================================================
// FREEDOMLPG — Netlify Function: aula-aluno
// ------------------------------------------------------------
// Deixa o ALUNO abrir a apresentação e o worksheet de uma aula que ele
// teve, sem login no LPG. Cada aula ganha um código longo e sorteado; o
// link com o código é entregue pelo FreedomApp só a quem teve a aula.
//
//   GET  ?c=codigo            a aula, sem nada que seja do professor
//   POST { tokenGestao, ids } os códigos das aulas (cria os que faltam).
//                             Pedido pelo servidor do FreedomApp com o
//                             token de alguém da equipe da Gestão.
//
// aulas_codigos/{planId} = { codigo }   aulas_publicas/{codigo} = { planId }
// As duas coleções são fechadas para o navegador (firestore.rules).
// ============================================================
const crypto = require("crypto");
const { HttpError, iniciar, conferirToken, buscarFicha } = require("./login-gestao").interno;
const { posicaoDaAula } = require("./lib/caminho");

const EQUIPE = ["dono", "secretaria", "professor"];
const txt = (v) => (typeof v === "string" ? v : "");

// Lista do que ENTRA (e não do que sai): campo novo na aula nunca aparece
// para o aluno por esquecimento. teacherNotes, autor e dono ficam fora.
const paraAluno = (p) => JSON.parse(JSON.stringify({
  id: p.id, title: txt(p.title), level: p.level, grammarTopic: txt(p.grammarTopic), vocabularyFocus: txt(p.vocabularyFocus),
  isQuickLesson: !!p.isQuickLesson, homework: txt(p.homework), audioConfig: p.audioConfig,
  illustrationImage: txt(p.illustrationImage) || undefined, vocabTranslations: p.vocabTranslations,
  sections: (p.sections || []).map((s) => ({ title: txt(s.title), studentContent: txt(s.studentContent), backgroundQuestions: s.backgroundQuestions })),
  quiz: (p.quiz || []).map((q) => ({ question: q.question, options: q.options, correctIndex: q.correctIndex, explanation: q.explanation })),
}));

exports.handler = async (event) => {
  const responder = (statusCode, body, cache = "no-store") => ({
    statusCode, headers: { "Content-Type": "application/json", "Cache-Control": cache, "X-Robots-Tag": "noindex" }, body: JSON.stringify(body),
  });
  try {
    const { db, authGestao } = iniciar();

    if (event.httpMethod === "GET") {
      const codigo = event.queryStringParameters?.c || "";
      if (!/^[a-f0-9]{32}$/.test(codigo)) return responder(404, { error: "Aula não encontrada." });
      const link = await db.collection("aulas_publicas").doc(codigo).get();
      const aula = link.exists && await db.collection("plans").doc(link.data().planId).get();
      if (!aula || !aula.exists) return responder(404, { error: "Aula não encontrada." });
      return responder(200, paraAluno({ ...aula.data(), id: aula.id }), "private, max-age=300");
    }

    if (event.httpMethod !== "POST") return responder(405, { error: "Método não permitido." });
    let body;
    try { body = JSON.parse(event.body) || {}; } catch { return responder(400, { error: "Pedido inválido." }); }
    const { uid } = await conferirToken(authGestao, body.tokenGestao, "Sua sessão da Gestão expirou. Entre de novo.");
    await buscarFicha(uid, body.tokenGestao, EQUIPE);
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).filter((i) => typeof i === "string" && /^[a-z0-9-]{8,60}$/i.test(i)))].slice(0, 500);

    const codigos = {};
    await Promise.all(ids.map(async (id) => {
      const aula = await db.collection("plans").doc(id).get();
      if (!aula.exists) return;
      const ref = db.collection("aulas_codigos").doc(id);
      // Transação: duas sincronizações ao mesmo tempo ficam com o mesmo código.
      // `passo`: lugar da aula na sequência gramatical, igual nas três plataformas.
      codigos[id] = { titulo: txt(aula.data().title), passo: posicaoDaAula(aula.data()) || undefined, codigo: await db.runTransaction(async (tx) => {
        const ja = await tx.get(ref);
        if (ja.exists) return ja.data().codigo;
        const codigo = crypto.randomBytes(16).toString("hex");
        tx.set(ref, { codigo });
        tx.set(db.collection("aulas_publicas").doc(codigo), { planId: id, criadoEm: Date.now() });
        return codigo;
      }) };
    }));
    return responder(200, { codigos });
  } catch (e) {
    if (e instanceof HttpError) return responder(e.status, { error: e.message });
    console.error("[aula-aluno] erro inesperado:", e);
    return responder(500, { error: "Não consegui abrir a aula agora. Tente de novo em instantes." });
  }
};
