import { db } from './firebase';
import { doc, getDoc, setDoc, arrayUnion, arrayRemove } from 'firebase/firestore';

// ── FAVORITOS DO PROFESSOR ────────────────────────────────────────
// Cada professor tem UM documento em favorites/{uid}:
//   { planIds: ['id-da-aula', ...], updatedAt: 1765... }
//
// POR QUE UM DOCUMENTO SEPARADO (e não um campo em users/{uid}):
// o doc do perfil pode guardar a foto em base64 (perto do limite de 1 MB
// do Firestore). Separar evita que favoritar falhe por causa da foto, e
// deixa os favoritos fáceis de ler em outras telas no futuro (ex.: o
// "Importar da Freedom Library" das Turmas).
//
// POR QUE arrayUnion / arrayRemove:
// são operações "atômicas" — o próprio Firestore acrescenta ou tira o id
// da lista. Se o professor favoritar em duas abas ao mesmo tempo, uma
// não apaga o que a outra fez (o que aconteceria se lêssemos a lista,
// mudássemos no navegador e gravássemos a lista inteira de volta).
//
// Aula apagada que estava nos favoritos: o id fica "sobrando" na lista,
// mas é inofensivo — a tela só mostra favoritos que existem no acervo.

const FAVORITES_COLLECTION = 'favorites';

export const getFavoritePlanIds = async (uid: string): Promise<string[]> => {
  try {
    const snap = await getDoc(doc(db, FAVORITES_COLLECTION, uid));
    if (!snap.exists()) return [];
    const ids = snap.data().planIds;
    return Array.isArray(ids) ? ids : [];
  } catch (e) {
    console.error('Erro ao buscar favoritos:', e);
    return [];
  }
};

// Liga (favorite = true) ou desliga (false) o favorito de uma aula.
// O { merge: true } cria o documento na primeira vez e, depois, só mexe
// nos campos enviados. Devolve false se a gravação falhar, para a tela
// desfazer o coração e avisar o professor.
export const setPlanFavorite = async (uid: string, planId: string, favorite: boolean): Promise<boolean> => {
  try {
    await setDoc(
      doc(db, FAVORITES_COLLECTION, uid),
      {
        planIds: favorite ? arrayUnion(planId) : arrayRemove(planId),
        updatedAt: Date.now(),
      },
      { merge: true }
    );
    return true;
  } catch (e) {
    console.error('Erro ao salvar favorito:', e);
    return false;
  }
};
