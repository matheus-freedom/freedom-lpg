import { auth } from './firebase';

// A IA é paga, então o servidor confere quem está pedindo: a equipe vai com
// o login; o aluno, que não tem login no LPG, com o código da aula aberta.
let codigoDaAula = '';
export const usarCodigoDaAula = (codigo: string) => { codigoDaAula = codigo; };

export const pedidoDeIa = async (action: string, payload: Record<string, any>): Promise<RequestInit> => {
  await auth.authStateReady();
  const token = await auth.currentUser?.getIdToken();
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action, payload, ...(token || !codigoDaAula ? {} : { codigo: codigoDaAula }) }),
  };
};
