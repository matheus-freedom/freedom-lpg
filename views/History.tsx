
import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LessonPlan, User } from '../types';
import FredGuide from '../components/FredGuide';
import FavoriteButton from '../components/FavoriteButton';
import { getSavedPlans, deletePlanSafely, isPlanOwnedBy } from '../services/storageService';
import { getFavoritePlanIds, setPlanFavorite } from '../services/favoritesService';

// As três "pastas" da biblioteca e como cada uma aparece no endereço
// (#/history, #/history?aulas=minhas, #/history?aulas=favoritas).
type OwnershipFilter = 'ALL' | 'MINE' | 'FAV';
const FILTER_TO_PARAM: Record<OwnershipFilter, string | null> = { ALL: null, MINE: 'minhas', FAV: 'favoritas' };
const paramToFilter = (value: string | null): OwnershipFilter =>
  value === 'minhas' ? 'MINE' : value === 'favoritas' ? 'FAV' : 'ALL';
const FOLDERS: { id: OwnershipFilter; label: string }[] = [
  { id: 'ALL', label: 'Banco Global' },
  { id: 'MINE', label: 'Minhas Aulas' },
  { id: 'FAV', label: 'Favoritos' },
];

// O professor logado vem do App.tsx (lido do Firebase Auth), igual à Home
// e às Turmas. Antes esta tela lia localStorage('freedom_user'), que ficou
// vazio depois da migração para o Firebase — por isso "Minhas Aulas" não
// filtrava nada e o botão de excluir nunca aparecia.
interface HistoryProps {
  user: User;
}

const History: React.FC<HistoryProps> = ({ user }) => {
  const [plans, setPlans] = useState<LessonPlan[]>([]);
  const [filteredPlans, setFilteredPlans] = useState<LessonPlan[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [levelFilter, setLevelFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  // A pasta escolhida (Banco Global / Minhas Aulas / Favoritos) fica
  // guardada no endereço. Assim, quando o professor abre uma aula e volta,
  // continua na mesma pasta, em vez de cair de novo no banco global.
  // O replace evita criar uma entrada no histórico a cada clique.
  const [searchParams, setSearchParams] = useSearchParams();
  const ownershipFilter = paramToFilter(searchParams.get('aulas'));
  const setOwnershipFilter = (value: OwnershipFilter) => {
    const next = new URLSearchParams(searchParams);
    const param = FILTER_TO_PARAM[value];
    if (param) next.set('aulas', param);
    else next.delete('aulas');
    setSearchParams(next, { replace: true });
  };

  // Ids das aulas favoritas do professor logado. Um Set responde
  // "esta aula é favorita?" na hora, mesmo com centenas de cards.
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [favoriteError, setFavoriteError] = useState('');

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      // As duas buscas saem juntas (Promise.all), em vez de uma esperar a outra.
      const [savedPlans, favIds] = await Promise.all([
        getSavedPlans(),
        user.id ? getFavoritePlanIds(user.id) : Promise.resolve([] as string[]),
      ]);
      setPlans(savedPlans);
      setFavoriteIds(new Set(favIds));
      setLoading(false);
    };
    fetchData();
  }, [user.id]);

  // Clique no coração. O coração muda NA HORA (atualização "otimista") e a
  // gravação no Firebase acontece em seguida. Se a gravação falhar, o
  // coração volta ao que era e aparece um aviso — assim a tela nunca
  // mostra um favorito que não foi salvo.
  const toggleFavorite = async (planId: string) => {
    if (!user.id) return;
    const willBeFavorite = !favoriteIds.has(planId);
    const apply = (favorite: boolean) =>
      setFavoriteIds(prev => {
        const next = new Set(prev);
        if (favorite) next.add(planId);
        else next.delete(planId);
        return next;
      });

    apply(willBeFavorite);
    const ok = await setPlanFavorite(user.id, planId, willBeFavorite);
    if (!ok) {
      apply(!willBeFavorite);
      setFavoriteError('Não foi possível salvar o favorito. Verifique sua conexão e tente de novo.');
    }
  };

  // O aviso de erro some sozinho depois de 4 segundos.
  useEffect(() => {
    if (!favoriteError) return;
    const timer = setTimeout(() => setFavoriteError(''), 4000);
    return () => clearTimeout(timer);
  }, [favoriteError]);

  useEffect(() => {
    let result = plans;

    // Filter by ownership — pelo uid do professor, não pelo nome.
    if (ownershipFilter === 'MINE') {
      result = result.filter(p => isPlanOwnedBy(p, user.id));
    }

    // Favoritos: só as aulas cujo id está na lista do professor.
    if (ownershipFilter === 'FAV') {
      result = result.filter(p => favoriteIds.has(p.id));
    }

    if (searchTerm) {
      result = result.filter(p => 
        p.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        p.grammarTopic.toLowerCase().includes(searchTerm.toLowerCase()) ||
        p.vocabularyFocus.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    if (levelFilter !== 'ALL') {
      result = result.filter(p => p.level === levelFilter);
    }

    if (typeFilter !== 'ALL') {
      result = result.filter(p => typeFilter === 'QUICK' ? p.isQuickLesson : !p.isQuickLesson);
    }

    setFilteredPlans(result);
  }, [plans, searchTerm, levelFilter, typeFilter, ownershipFilter, user.id, favoriteIds]);

  // Quantas favoritas existem de fato no acervo (ids de aulas apagadas
  // não contam). Usado para escolher a mensagem da pasta vazia.
  const favoritesInLibrary = plans.filter(p => favoriteIds.has(p.id)).length;

  const deletePlan = async (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    if(window.confirm('Excluir este plano de aula permanentemente?')) {
      await deletePlanSafely(id);
      const updated = plans.filter(p => p.id !== id);
      setPlans(updated);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <FredGuide message="Welcome to the Freedom Library! Este é o nosso legado compartilhado. Aqui você encontra suas criações e as aulas incríveis de outros teachers. Use os filtros para explorar o banco global!" />
      
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-10 gap-6">
        <div>
          <h1 className="text-4xl font-black text-freedom-gray tracking-tighter uppercase leading-none">
            Freedom <span className="text-freedom-orange">Library</span>
          </h1>
          <p className="text-gray-400 font-bold text-xs uppercase tracking-widest mt-2">Banco de Dados Global da Escola</p>
        </div>
        {/* flex-wrap: no celular, o botão "+ Nova Aula" desce para a linha de
            baixo em vez de empurrar as pastas para fora da tela. */}
        <div className="flex flex-wrap gap-4">
          <div className="flex bg-gray-100 p-1 rounded-2xl shadow-inner border border-gray-200">
            {FOLDERS.map(folder => (
              <button
                key={folder.id}
                onClick={() => setOwnershipFilter(folder.id)}
                aria-pressed={ownershipFilter === folder.id}
                className={`px-3 sm:px-6 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest whitespace-nowrap transition-all ${ownershipFilter === folder.id ? 'bg-white text-freedom-orange shadow-md' : 'text-gray-400 hover:text-gray-600'}`}
              >
                {folder.label}
              </button>
            ))}
          </div>
          <Link to="/quick-generate" className="bg-freedom-orange text-white px-8 py-3 rounded-2xl font-black text-sm uppercase tracking-widest shadow-lg hover:scale-105 transition-all active:scale-95 border-b-4 border-orange-800">
            + Nova Aula
          </Link>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 mb-8 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div>
          <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Buscar Conteúdo</label>
          <input 
            type="text" 
            placeholder="Tópico, gramática, título..."
            className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl focus:border-freedom-orange outline-none font-medium text-sm transition-all"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Nível CEFR</label>
          <select 
            className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl focus:border-freedom-orange outline-none font-bold text-sm"
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
          >
            <option value="ALL">Todos os Níveis</option>
            <option value="A1">A1 - Beginner</option>
            <option value="A2">A2 - Elementary</option>
            <option value="B1">B1 - Intermediate</option>
            <option value="B2">B2 - Upper Intermediate</option>
            <option value="C1">C1 - Advanced</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Metodologia</label>
          <div className="flex bg-gray-100 p-1 rounded-xl">
            {['ALL', 'QUICK', 'STANDARD'].map(type => (
              <button
                key={type}
                onClick={() => setTypeFilter(type)}
                className={`flex-1 py-2 text-[10px] font-black uppercase rounded-lg transition-all ${typeFilter === type ? 'bg-white text-freedom-orange shadow-sm' : 'text-gray-400'}`}
              >
                {type === 'ALL' ? 'Todos' : type}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="w-10 h-10 border-4 border-freedom-orange border-t-transparent rounded-full animate-spin"></div>
        </div>
      ) : filteredPlans.length === 0 && ownershipFilter === 'FAV' && favoritesInLibrary === 0 ? (
        // Pasta Favoritos vazia porque o professor ainda não favoritou nada
        // (e não por causa dos filtros): explicamos como usar o coração.
        <div className="text-center py-32 bg-white rounded-[3rem] shadow-sm border border-dashed border-gray-200 px-6">
          <div className="text-6xl mb-4 text-red-500">♡</div>
          <p className="text-gray-400 font-bold uppercase text-sm tracking-widest">Você ainda não tem aulas favoritas.</p>
          <p className="text-gray-400 text-sm mt-2">Toque no coração no canto de qualquer aula para guardá-la aqui.</p>
          <button onClick={() => setOwnershipFilter('ALL')} className="mt-4 text-freedom-orange font-black text-xs uppercase hover:underline">Ver o Banco Global</button>
        </div>
      ) : filteredPlans.length === 0 ? (
        <div className="text-center py-32 bg-white rounded-[3rem] shadow-sm border border-dashed border-gray-200">
          <div className="text-6xl mb-4">📚</div>
          <p className="text-gray-400 font-bold uppercase text-sm tracking-widest">Nenhuma aula encontrada nos filtros selecionados.</p>
          <button onClick={() => {setSearchTerm(''); setLevelFilter('ALL'); setTypeFilter('ALL'); setOwnershipFilter('ALL');}} className="mt-4 text-freedom-orange font-black text-xs uppercase hover:underline">Limpar Filtros</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {filteredPlans.map((plan) => {
            const isMine = isPlanOwnedBy(plan, user.id);
            return (
              <Link key={plan.id} to={`/lesson/${plan.id}`} className="group bg-white rounded-[2.5rem] shadow-sm hover:shadow-2xl transition-all border border-gray-100 relative flex flex-col h-full overflow-hidden">
                
                {/* Image Header */}
                <div className="h-40 w-full relative overflow-hidden bg-gray-200 shrink-0">
                  {plan.illustrationImage ? (
                    <img 
                      src={plan.illustrationImage} 
                      alt={plan.title} 
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                    />
                  ) : (
                    <div className={`w-full h-full flex items-center justify-center bg-gradient-to-br ${
                      plan.level.startsWith('A') ? 'from-orange-400 to-orange-600' : 
                      plan.level.startsWith('B') ? 'from-gray-700 to-gray-900' : 
                      'from-black to-gray-800'
                    }`}>
                      <span className="text-white font-black text-4xl opacity-20 italic">{plan.level}</span>
                    </div>
                  )}
                  
                  {/* Tags over image */}
                  <div className="absolute top-4 left-4 flex space-x-2">
                    <span className="bg-freedom-orange text-white px-4 py-1.5 rounded-full text-[10px] font-black shadow-lg border border-white/20">{plan.level}</span>
                    {plan.isQuickLesson && (
                      <span className="bg-freedom-gray text-freedom-orange px-4 py-1.5 rounded-full text-[10px] font-black shadow-lg border border-freedom-orange/30">QUICK</span>
                    )}
                  </div>

                  {/* Coração no canto superior direito, alinhado com as tags da esquerda. */}
                  <FavoriteButton
                    active={favoriteIds.has(plan.id)}
                    onToggle={() => toggleFavorite(plan.id)}
                    className="absolute top-2.5 right-3 z-10"
                  />

                  <div className="absolute bottom-0 left-0 w-full h-1/2 bg-gradient-to-t from-black/60 to-transparent"></div>
                  <div className="absolute bottom-3 right-4">
                     <span className="text-[9px] text-white font-black uppercase tracking-tighter drop-shadow-md opacity-80">{new Date(plan.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>

                {/* Content */}
                <div className="p-7 flex flex-col flex-1">
                  <div className="mb-4">
                    {isMine && (
                      <span className="inline-block bg-green-500 text-white px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-tighter mb-2">Minha Aula</span>
                    )}
                    <h3 className="text-lg font-black text-freedom-gray group-hover:text-freedom-orange transition-colors leading-tight uppercase tracking-tighter line-clamp-2">
                      {plan.title}
                    </h3>
                  </div>

                  <div className="space-y-3 mb-6">
                    <div className="flex items-center text-[11px] font-bold text-gray-500 bg-gray-50 p-3 rounded-2xl border border-gray-100">
                       <span className="text-freedom-orange mr-2">📚</span>
                       <span className="truncate">Grammar: {plan.grammarTopic}</span>
                    </div>
                    <div className="flex items-center text-[11px] font-bold text-gray-500 bg-gray-50 p-3 rounded-2xl border border-gray-100">
                       <span className="text-freedom-orange mr-2">🎯</span>
                       <span className="truncate">Focus: {plan.vocabularyFocus}</span>
                    </div>
                  </div>

                  <div className="mt-auto flex items-center justify-between pt-5 border-t border-gray-50">
                    <div className="flex flex-col">
                      <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest leading-none mb-1">Created By</p>
                      <p className="text-[10px] font-bold text-freedom-gray leading-none truncate max-w-[120px]">{plan.authorName || 'Teacher'}</p>
                    </div>
                    <div className="flex items-center space-x-3">
                       <div className="flex items-center space-x-2 text-[9px] font-black text-gray-400 uppercase">
                          <span>⏱ {plan.duration}</span>
                       </div>
                       {isMine && (
                        <button 
                          onClick={(e) => deletePlan(plan.id, e)}
                          className="p-2 text-gray-200 hover:text-red-500 transition-colors"
                        >
                          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" /></svg>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Aviso quando um favorito não pôde ser salvo (some sozinho). */}
      {favoriteError && (
        <div role="alert" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-freedom-gray text-white text-sm font-bold px-5 py-3 rounded-2xl shadow-2xl max-w-[90vw] text-center">
          {favoriteError}
        </div>
      )}
    </div>
  );
};

export default History;
