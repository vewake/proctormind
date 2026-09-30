/**
 * Inline script for <head>: applies the saved/system theme before paint to avoid a flash, and writes the
 * browser's IANA time zone into the `pm-tz` cookie on every page (landing, login, onboarding…) so the first
 * dashboard / plan / progress render already uses the user's day instead of UTC (TimeZoneSync then has nothing
 * to correct, so no refresh flash).
 */
export const themeScript = `(function(){try{var t=localStorage.getItem('pm-theme');var d=t?t==='dark':window.matchMedia('(prefers-color-scheme: dark)').matches;if(d)document.documentElement.classList.add('dark');}catch(e){}try{var z=Intl.DateTimeFormat().resolvedOptions().timeZone;if(z&&z.length<=64){var v=encodeURIComponent(z);if(document.cookie.split('; ').indexOf('pm-tz='+v)<0)document.cookie='pm-tz='+v+'; path=/; max-age=31536000; samesite=lax';}}catch(e){}})();`;
