// ============================================================
// Quem pode usar a IA (que é paga).
//
//   - Equipe: logada no LPG. Vale para tudo.
//   - Aluno: sem login, com o código da aula que ele abriu. Só para o que
//     a apresentação e o worksheet usam (tradução e áudio), com limite.
//   - Outra function: pedido assinado. A gemini-background tem endereço
//     público e não recebe login; sem a assinatura, qualquer pessoa na
//     internet geraria aulas na conta da escola.
// ============================================================
const { createHmac, timingSafeEqual } = require("crypto");
const { HttpError, iniciar } = require("../login-gestao").interno;

const DO_ALUNO = ["translate", "translateVocab", "generateAudio"];
const SO_ADMIN = ["generateInspirations"];
const LIMITE_DO_ALUNO = 200; // pedidos por aula e por dia

// A chave já existe no servidor e é secreta: nada novo para configurar.
const segredo = () => process.env.FIREBASE_PRIVATE_KEY || "";
const assinar = (jobId, action) => createHmac("sha256", segredo()).update(`lpg-ia:${jobId}:${action}`).digest("hex");
const assinaturaValida = (jobId, action, assinatura) => {
  if (!segredo() || typeof assinatura !== "string") return false;
  const a = Buffer.from(assinar(jobId, action)), b = Buffer.from(assinatura);
  return a.length === b.length && timingSafeEqual(a, b);
};

const curto = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;
const pedidoRazoavel = (action, p = {}) =>
  action === "translate" ? curto(p.word, 80)
    : action === "generateAudio" ? curto(p.text, 12000)
      : action === "translateVocab" ? Array.isArray(p.words) && p.words.length <= 20 && p.words.every((w) => curto(w, 80)) : true;

const autorizar = async (event, { action, payload, codigo }) => {
  const { db, auth } = iniciar();
  const m = /^Bearer (.+)$/.exec(event.headers.authorization || event.headers.Authorization || "");
  if (!pedidoRazoavel(action, payload)) throw new HttpError(400, "Pedido inválido.");
  if (m) {
    let quem;
    try { quem = await auth.verifyIdToken(m[1]); } catch { throw new HttpError(401, "Sua sessão expirou. Entre de novo."); }
    // Mesma regra do banco (firestore.rules, equipe()).
    if (!quem.gestaoUid && !(await db.collection("users").doc(quem.uid).get()).exists) throw new HttpError(403, "Seu acesso não permite isso.");
    if (SO_ADMIN.includes(action) && quem.lpgAdmin !== true) throw new HttpError(403, "Só o administrador pode fazer isso.");
    return;
  }
  if (DO_ALUNO.includes(action) && /^[a-f0-9]{32}$/.test(codigo || "") && (await db.collection("aulas_publicas").doc(codigo).get()).exists) {
    const ref = db.collection("ia_uso").doc(`${codigo}_${new Date().toISOString().slice(0, 10)}`);
    const usados = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref), n = (s.exists ? s.data().n : 0) + 1;
      if (n <= LIMITE_DO_ALUNO) tx.set(ref, { n });
      return n;
    });
    if (usados > LIMITE_DO_ALUNO) throw new HttpError(429, "Limite de hoje atingido nesta aula. Tente amanhã.");
    return;
  }
  throw new HttpError(401, "Entre no LPG para usar esta função.");
};

module.exports = { autorizar, assinar, assinaturaValida, HttpError };
