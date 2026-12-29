import { deleteApp, initializeApp, FirebaseApp } from 'firebase/app';
import {
  Auth, getAuth, inMemoryPersistence, sendPasswordResetEmail, setPersistence,
  signInWithCustomToken, signInWithEmailAndPassword,
} from 'firebase/auth';
import { auth } from './firebase';

/**
 * ─── Entrar no LPG com o login da Gestão ───────────────────────────────────
 *
 * A senha é conferida direto no Firebase da Gestão, numa conexão temporária
 * que existe só durante o login. O servidor (netlify/functions/login-gestao)
 * recebe apenas o comprovante e devolve a entrada para a conta do LPG que já
 * pertence ao professor, com as aulas e turmas dele.
 */

// Estes dados são públicos por natureza (identificam o projeto, não dão
// acesso a nada). São os mesmos de src/lib/firebase.ts no freedom-gestao.
const gestaoConfig = {
  apiKey: 'AIzaSyBI_BdJZ-gR7N3ToYDn2JiGhPEPYY9sTIQ',
  authDomain: 'freedom-gestao.firebaseapp.com',
  projectId: 'freedom-gestao',
};

const ENDPOINT = window.location.hostname === 'localhost'
  ? 'http://localhost:8888/.netlify/functions/login-gestao'
  : '/.netlify/functions/login-gestao';

export type ResultadoLogin =
  | { status: 'ok' }
  | { status: 'precisa_vincular'; nome: string; tokenGestao: string };

// Conexão descartável: nada fica salvo no navegador, e a tela principal só
// percebe um login quando o token final chega.
const comConexaoTemporaria = async <T,>(config: object, fn: (a: Auth) => Promise<T>): Promise<T> => {
  const app: FirebaseApp = initializeApp(config, `temp-${Date.now()}-${Math.random()}`);
  try {
    const temp = getAuth(app);
    await setPersistence(temp, inMemoryPersistence);
    return await fn(temp);
  } finally {
    await deleteApp(app);
  }
};

const traduzirErro = (e: any, credencialErrada: string): Error => {
  const code: string = e?.code || '';
  console.error('[login]', code || e);
  if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email'].includes(code)) return new Error(credencialErrada);
  if (code === 'auth/too-many-requests') return new Error('Muitas tentativas seguidas. Espere alguns minutos ou use "Esqueci minha senha".');
  if (code === 'auth/user-disabled') return new Error('Esta conta está desativada. Fale com a coordenação da Freedom.');
  if (code === 'auth/network-request-failed') return new Error('Sem conexão com a internet. Confira e tente de novo.');
  return new Error('Não consegui entrar agora. Tente de novo em instantes.');
};

const pegarToken = (config: object, email: string, senha: string, credencialErrada: string) =>
  comConexaoTemporaria(config, async (temp) => {
    try {
      return await (await signInWithEmailAndPassword(temp, email.trim(), senha)).user.getIdToken();
    } catch (e) {
      throw traduzirErro(e, credencialErrada);
    }
  });

const chamar = async (corpo: Record<string, string>): Promise<any> => {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  } catch {
    throw new Error('Sem conexão com a internet. Confira e tente de novo.');
  }
  const dados = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(dados.error || 'Não consegui entrar agora. Tente de novo em instantes.');
  // Entrar aqui dispara o onAuthStateChanged do App.tsx, que abre a Home.
  if (dados.status === 'ok') await signInWithCustomToken(auth, dados.token);
  return dados;
};

export const entrarComGestao = async (email: string, senha: string): Promise<ResultadoLogin> => {
  const tokenGestao = await pegarToken(gestaoConfig, email, senha, 'E-mail ou senha incorretos. Use os mesmos da Freedom Gestão.');
  const dados = await chamar({ action: 'entrar', tokenGestao });
  return dados.status === 'ok' ? { status: 'ok' } : { status: 'precisa_vincular', nome: dados.nome || '', tokenGestao };
};

export const vincularContaAntiga = async (tokenGestao: string, emailLpg: string, senhaLpg: string): Promise<void> => {
  const tokenLpg = await pegarToken(auth.app.options, emailLpg, senhaLpg, 'E-mail ou senha antigos do LPG incorretos.');
  await chamar({ action: 'vincular', tokenGestao, tokenLpg });
};

export const criarContaNova = async (tokenGestao: string): Promise<void> => {
  await chamar({ action: 'criar', tokenGestao });
};

const enviarRedefinicao = (config: object, email: string): Promise<void> =>
  comConexaoTemporaria(config, async (temp) => {
    try {
      await sendPasswordResetEmail(temp, email.trim());
    } catch (e: any) {
      if (e?.code === 'auth/user-not-found') return; // não revela quem tem conta
      throw traduzirErro(e, 'Confira o e-mail digitado.');
    }
  });

// O e-mail de redefinição sai do Firebase da Gestão e vale para as duas.
export const redefinirSenha = (email: string) => enviarRedefinicao(gestaoConfig, email);
// Só para quem não lembra a senha antiga do LPG na hora de ligar as contas.
export const redefinirSenhaAntiga = (email: string) => enviarRedefinicao(auth.app.options, email);

// Saída de emergência durante a transição: o login antigo do LPG.
export const entrarComLoginAntigo = async (email: string, senha: string): Promise<void> => {
  try {
    await signInWithEmailAndPassword(auth, email.trim(), senha);
  } catch (e) {
    throw traduzirErro(e, 'E-mail ou senha antigos do LPG incorretos.');
  }
};
