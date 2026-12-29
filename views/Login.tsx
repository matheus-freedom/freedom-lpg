import React, { useState } from 'react';
import {
  criarContaNova, entrarComGestao, entrarComLoginAntigo, redefinirSenha, redefinirSenhaAntiga, vincularContaAntiga,
} from '../services/loginGestao';

// entrar   → login da Gestão (o caminho normal)
// vincular → primeira vez, quando não dá para saber sozinho qual é a conta do LPG
// antigo   → login antigo do LPG, enquanto durar a transição
type Etapa = 'entrar' | 'vincular' | 'antigo';

const inputCls = 'w-full p-4 bg-white/5 border border-white/10 rounded-2xl outline-none text-white text-sm focus:border-freedom-orange transition-colors';
const labelCls = 'block text-xs font-bold text-gray-300 mb-2 ml-1';
const linkCls = 'text-sm text-gray-300 font-semibold hover:text-freedom-orange transition-colors disabled:opacity-50';

const Login: React.FC = () => {
  const [etapa, setEtapa] = useState<Etapa>('entrar');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [nome, setNome] = useState('');
  const [tokenGestao, setTokenGestao] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  const irPara = (nova: Etapa) => {
    setEtapa(nova); setSenha(''); setErro(''); setAviso('');
    if (nova === 'vincular') setEmail('');
  };

  const executar = async (acao: () => Promise<void>) => {
    setOcupado(true); setErro(''); setAviso('');
    try {
      await acao();
    } catch (e: any) {
      setErro(e?.message || 'Não consegui entrar agora. Tente de novo em instantes.');
    } finally {
      setOcupado(false);
    }
  };

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    executar(async () => {
      if (etapa === 'antigo') return entrarComLoginAntigo(email, senha);
      if (etapa === 'vincular') return vincularContaAntiga(tokenGestao, email, senha);
      const r = await entrarComGestao(email, senha);
      if (r.status === 'precisa_vincular') {
        setTokenGestao(r.tokenGestao);
        setNome(r.nome.split(' ')[0]);
        irPara('vincular');
      }
    });
  };

  const criar = () => {
    if (!window.confirm('Confirma que você nunca teve conta no LPG? Se já teve, volte e use o login antigo: suas aulas e turmas estão nele.')) return;
    executar(() => criarContaNova(tokenGestao));
  };

  const esqueci = () => {
    const daGestao = etapa === 'entrar';
    if (!email.trim()) { setErro(daGestao ? 'Digite seu e-mail da Gestão primeiro.' : 'Digite seu e-mail antigo do LPG primeiro.'); return; }
    executar(async () => {
      await (daGestao ? redefinirSenha : redefinirSenhaAntiga)(email);
      setAviso(daGestao
        ? 'Se este e-mail tiver acesso à Gestão, você vai receber um link para criar uma senha nova. Ela vale para a Gestão e para o LPG.'
        : 'Se este e-mail tiver conta no LPG, você vai receber um link para criar uma senha nova. Depois volte aqui e use essa senha.');
    });
  };

  const textos = {
    entrar: { titulo: 'Entre com seu login da Gestão', apoio: 'É o mesmo e-mail e a mesma senha da Freedom Gestão.', botao: 'Entrar' },
    vincular: { titulo: `${nome ? `${nome}, falta` : 'Falta'} ligar sua conta antiga`, apoio: 'Digite o e-mail e a senha que você usava no LPG. O e-mail pode ser diferente do da Gestão. É só desta vez, para trazer suas aulas e turmas.', botao: 'Ligar e entrar' },
    antigo: { titulo: 'Entre com o login antigo do LPG', apoio: 'Use só se o login da Gestão não funcionar.', botao: 'Entrar' },
  }[etapa];

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-4 py-12 relative overflow-hidden font-sans">
      <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-freedom-orange/10 rounded-full blur-[120px] animate-pulse"></div>

      <div className="max-w-md w-full z-10">
        <div className="text-center mb-10">
          <h1 className="text-5xl font-black text-white tracking-tighter drop-shadow-[0_0_20px_rgba(247,147,30,0.3)]">
            FREEDOM<span className="text-freedom-orange">LPG</span>
          </h1>
        </div>

        <div className="bg-white/5 backdrop-blur-2xl p-8 lg:p-10 rounded-[3rem] border border-white/10 shadow-2xl">
          <h2 className="text-xl font-bold text-white">{textos.titulo}</h2>
          <p className="text-sm text-gray-300 mt-2 mb-6">{textos.apoio}</p>

          <form onSubmit={enviar} className="space-y-5">
            <div>
              <label htmlFor="email" className={labelCls}>E-mail</label>
              <input id="email" type="email" required autoComplete="email" className={inputCls}
                value={email} onChange={e => setEmail(e.target.value)} />
            </div>
            <div>
              <label htmlFor="senha" className={labelCls}>Senha</label>
              <input id="senha" type="password" required autoComplete="current-password" className={inputCls}
                value={senha} onChange={e => setSenha(e.target.value)} />
            </div>

            {erro && <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-400/30 rounded-2xl p-4">{erro}</p>}
            {aviso && <p role="status" className="text-sm text-green-200 bg-green-500/10 border border-green-400/30 rounded-2xl p-4">{aviso}</p>}

            <button type="submit" disabled={ocupado}
              className="w-full bg-freedom-orange text-white py-4 rounded-2xl font-bold text-base hover:brightness-110 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-freedom-orange/20 disabled:opacity-70">
              {ocupado ? <div aria-label="Entrando" className="w-6 h-6 border-2 border-white/20 border-t-white rounded-full animate-spin"></div> : textos.botao}
            </button>
          </form>

          <div className="mt-8 pt-6 border-t border-white/10 flex flex-col items-center gap-4 text-center">
            <button type="button" onClick={esqueci} disabled={ocupado} className={linkCls}>
              {etapa === 'entrar' ? 'Esqueci minha senha' : 'Esqueci a senha antiga'}
            </button>
            {etapa === 'entrar' && (
              <button type="button" onClick={() => irPara('antigo')} disabled={ocupado} className={linkCls}>Entrar com o login antigo do LPG</button>
            )}
            {etapa === 'vincular' && (
              <button type="button" onClick={criar} disabled={ocupado} className={linkCls}>Nunca tive conta no LPG</button>
            )}
            {etapa !== 'entrar' && (
              <button type="button" onClick={() => irPara('entrar')} disabled={ocupado} className={linkCls}>Voltar</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
