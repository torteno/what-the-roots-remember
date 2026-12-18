// Runtime configuration (Vite env vars). See .env.example.
export const SUPABASE_URL: string = (import.meta.env.VITE_SUPABASE_URL as string) || '';
export const SUPABASE_ANON_KEY: string = (import.meta.env.VITE_SUPABASE_ANON_KEY as string) || '';
export const HAS_SUPABASE = SUPABASE_URL.startsWith('http') && SUPABASE_ANON_KEY.length > 20;

/** Public base URL used in join links / QR codes (defaults to current origin). */
export const PUBLIC_URL: string = (import.meta.env.VITE_PUBLIC_URL as string) || location.origin;

export const GAME_TITLE = 'What the Roots Remember';
export const AUTHOR = 'Owen MacDonald';

export const AUDIO = {
  opening: '/audio/badlands_opening.mp3',
  credits: '/audio/badlands_credits.mp3',
};

export const IS_DEV = import.meta.env.DEV;
