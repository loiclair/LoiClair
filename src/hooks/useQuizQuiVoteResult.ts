'use client';

import { useCallback, useSyncExternalStore } from 'react';
import type { QuiVoteReponse, QuiVoteScore } from '@/lib/quiz-qui-vote';
import { stockageLocal } from '@/lib/stockage-navigateur';

// Résultat enregistré du quiz « Qui vote comme ça ? », même mécanique que
// `useQuizQuiVoteResult` : localStorage, cache module-level, événement `storage`
// pour que le hub et la page se tiennent à jour. Lu par `QuiVoteClient` et
// `QuizQuiVoteHubCard`.
export const STORAGE_KEY = 'loiclair-quiz-qui-vote-v1';

export type QuizQuiVoteResult = QuiVoteScore & {
  answers: QuiVoteReponse[];
  completedAt: string;
  /** Empreinte de la réserve au moment de la partie (`QUIZ_QUI_VOTE_EMPREINTE`). */
  questionSetFingerprint: string;
};

// Cache module-level pour stabiliser les références : useSyncExternalStore
// re-render dès que la référence retournée change. On parse une seule fois par
// changement réel (raw string différent) et on réutilise le même objet sinon.
let cachedRaw: string | null = null;
let cachedValue: QuizQuiVoteResult | null = null;

function read(): QuizQuiVoteResult | null {
  if (typeof window === 'undefined') return null;
  const raw = stockageLocal.lire(STORAGE_KEY);
  if (raw === cachedRaw) return cachedValue;
  cachedRaw = raw;
  if (!raw) {
    cachedValue = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as QuizQuiVoteResult;
    cachedValue = parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    cachedValue = null;
  }
  return cachedValue;
}

function write(value: QuizQuiVoteResult | null) {
  if (typeof window === 'undefined') return;
  if (value === null) {
    stockageLocal.effacer(STORAGE_KEY);
    cachedRaw = null;
    cachedValue = null;
  } else {
    const serialized = JSON.stringify(value);
    stockageLocal.ecrire(STORAGE_KEY, serialized);
    cachedRaw = serialized;
    cachedValue = value;
  }
  window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
}

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

export type UseQuizQuiVoteResultReturn = {
  data: QuizQuiVoteResult | null;
  setResult: (score: QuiVoteScore, answers: QuiVoteReponse[], questionSetFingerprint: string) => void;
  clear: () => void;
};

export function useQuizQuiVoteResult(): UseQuizQuiVoteResultReturn {
  const data = useSyncExternalStore(subscribe, read, () => null);

  const setResult = useCallback(
    (score: QuiVoteScore, answers: QuiVoteReponse[], questionSetFingerprint: string) => {
      write({ ...score, answers, questionSetFingerprint, completedAt: new Date().toISOString() });
    },
    [],
  );

  const clear = useCallback(() => {
    write(null);
  }, []);

  return { data, setResult, clear };
}
