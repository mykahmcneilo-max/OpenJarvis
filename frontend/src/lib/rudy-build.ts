export const RUDY_BUILD = import.meta.env.VITE_RUDY_COMMAND === '1' || import.meta.env.RUDY_BUILD === true;
export const CHAT_PATH = RUDY_BUILD ? '/chat' : '/';
