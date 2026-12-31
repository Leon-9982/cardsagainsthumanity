export interface AvatarDef {
  id: string;
  label: string;
  skin: string;
  skinShadow: string;
  hair: string;
  hairHi: string;
  hairStyle: 'short' | 'mohawk' | 'long' | 'bun' | 'slick' | 'curly' | 'beanie' | 'bob';
  shirt: string;
  shirtShadow: string;
  accent: string;
  glasses?: 'round' | 'shades' | 'none';
  accessory?: 'headphones' | 'chain' | 'earring' | 'none';
  mouth: 'smile' | 'smirk' | 'grin' | 'flat';
}

export const DEFAULT_AVATAR_ID = 'chill';

export const AVATARS: AvatarDef[] = [
  {
    id: 'chill',
    label: 'Chill',
    skin: '#f4cbb0',
    skinShadow: '#d89d79',
    hair: '#3b2416',
    hairHi: '#6b442b',
    hairStyle: 'short',
    shirt: '#2563eb',
    shirtShadow: '#1e3a8a',
    accent: '#93c5fd',
    glasses: 'none',
    accessory: 'headphones',
    mouth: 'smile',
  },
  {
    id: 'punk',
    label: 'Punk',
    skin: '#f7d8c5',
    skinShadow: '#dca88d',
    hair: '#e11d48',
    hairHi: '#fb7185',
    hairStyle: 'mohawk',
    shirt: '#27272a',
    shirtShadow: '#09090b',
    accent: '#fb7185',
    glasses: 'none',
    accessory: 'earring',
    mouth: 'smirk',
  },
  {
    id: 'goth',
    label: 'Goth',
    skin: '#f3e7e2',
    skinShadow: '#cbb7b0',
    hair: '#141418',
    hairHi: '#3f3f4e',
    hairStyle: 'long',
    shirt: '#3b0764',
    shirtShadow: '#1e0333',
    accent: '#c084fc',
    glasses: 'none',
    accessory: 'chain',
    mouth: 'flat',
  },
  {
    id: 'nerd',
    label: 'Nerd',
    skin: '#dda47f',
    skinShadow: '#b47852',
    hair: '#261710',
    hairHi: '#573726',
    hairStyle: 'curly',
    shirt: '#0f766e',
    shirtShadow: '#064e3b',
    accent: '#5eead4',
    glasses: 'round',
    accessory: 'none',
    mouth: 'grin',
  },
  {
    id: 'vip',
    label: 'VIP',
    skin: '#946142',
    skinShadow: '#663c24',
    hair: '#141418',
    hairHi: '#3f3f46',
    hairStyle: 'slick',
    shirt: '#b45309',
    shirtShadow: '#6b2e04',
    accent: '#fde047',
    glasses: 'shades',
    accessory: 'chain',
    mouth: 'smirk',
  },
  {
    id: 'chaos',
    label: 'Chaos',
    skin: '#cc8c64',
    skinShadow: '#9e623e',
    hair: '#ea580c',
    hairHi: '#fdba74',
    hairStyle: 'bun',
    shirt: '#be123c',
    shirtShadow: '#700723',
    accent: '#fda4af',
    glasses: 'none',
    accessory: 'earring',
    mouth: 'grin',
  },
  {
    id: 'cozy',
    label: 'Cozy',
    skin: '#f5d4bd',
    skinShadow: '#d4a382',
    hair: '#6b4226',
    hairHi: '#9b6742',
    hairStyle: 'beanie',
    shirt: '#15803d',
    shirtShadow: '#0c4420',
    accent: '#86efac',
    glasses: 'none',
    accessory: 'none',
    mouth: 'smile',
  },
  {
    id: 'retro',
    label: 'Retro',
    skin: '#e4b28f',
    skinShadow: '#b9825d',
    hair: '#7c2d12',
    hairHi: '#c2410c',
    hairStyle: 'bob',
    shirt: '#7e22ce',
    shirtShadow: '#471078',
    accent: '#f0abfc',
    glasses: 'shades',
    accessory: 'earring',
    mouth: 'smile',
  },
];

function getAvatar(id?: string): AvatarDef {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}

function renderHairBack(a: AvatarDef, gid: string): string {
  if (a.hairStyle === 'long') {
    return `<path d="M21 38 C18 60 19 80 23 89 L77 89 C81 80 82 60 79 38 Z" fill="url(#${gid}-hair)" />`;
  }
  if (a.hairStyle === 'bob') {
    return `<path d="M21 38 C19 58 23 70 30 72 L70 72 C77 70 81 58 79 38 Z" fill="url(#${gid}-hair)" />`;
  }
  if (a.hairStyle === 'bun') {
    return `<circle cx="50" cy="13" r="11" fill="url(#${gid}-hair)" />
      <ellipse cx="47" cy="9" rx="5" ry="2.5" fill="${a.hairHi}" fill-opacity="0.5"/>`;
  }
  return '';
}

function renderHairTop(a: AvatarDef, gid: string): string {
  switch (a.hairStyle) {
    case 'mohawk':
      return `<path d="M40 26 C39 10 44 4 50 3 C56 4 61 10 60 26 Z" fill="url(#${gid}-hair)" />
        <path d="M45 21 C45 12 48 8 50 7" stroke="${a.hairHi}" stroke-width="2.4" stroke-linecap="round" fill="none" stroke-opacity="0.7"/>
        <path d="M35 28 C44 21 56 21 65 28" stroke="#18181b" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
    case 'slick':
      return `<path d="M25 36 C24 16 40 12 58 14 C68 15 75 22 75 36 C68 25 36 23 25 36 Z" fill="url(#${gid}-hair)" />
        <path d="M33 21 C44 16 58 17 66 22" stroke="${a.hairHi}" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-opacity="0.65"/>`;
    case 'curly':
      return `<g fill="url(#${gid}-hair)">
        <circle cx="31" cy="27" r="8.5"/><circle cx="42" cy="19" r="9.5"/>
        <circle cx="57" cy="19" r="9.5"/><circle cx="69" cy="27" r="8.5"/>
        <circle cx="27" cy="36" r="6.5"/><circle cx="73" cy="36" r="6.5"/>
      </g>
      <circle cx="40" cy="16" r="3" fill="${a.hairHi}" fill-opacity="0.4"/>
      <circle cx="55" cy="16" r="3" fill="${a.hairHi}" fill-opacity="0.4"/>`;
    case 'beanie':
      return `<path d="M23 36 C23 14 77 14 77 36 Z" fill="${a.accent}" />
        <path d="M32 22 C44 15 58 15 68 22" stroke="#fff" stroke-opacity="0.35" stroke-width="2.5" fill="none" stroke-linecap="round"/>
        <rect x="21" y="29" width="58" height="10" rx="5" fill="url(#${gid}-shirt)" stroke="#000" stroke-opacity="0.28" stroke-width="1"/>
        <circle cx="50" cy="12" r="5.5" fill="${a.accent}" stroke="#000" stroke-opacity="0.15" stroke-width="1"/>`;
    case 'long':
    case 'bob':
    case 'bun':
      return `<path d="M24 38 C25 18 41 14 50 14 C59 14 75 18 76 38 C68 27 56 23 50 23 C44 23 32 27 24 38 Z" fill="url(#${gid}-hair)" />
        <path d="M34 22 C44 17 56 17 65 22" stroke="${a.hairHi}" stroke-width="2" fill="none" stroke-linecap="round" stroke-opacity="0.55"/>`;
    case 'short':
    default:
      return `<path d="M25 37 C24 18 37 14 50 14 C63 14 76 18 75 37 C70 26 60 23 50 23 C40 23 30 26 25 37 Z" fill="url(#${gid}-hair)" />
        <path d="M35 21 C45 16 56 16 64 21" stroke="${a.hairHi}" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-opacity="0.55"/>`;
  }
}

function renderAccessories(a: AvatarDef): string {
  const parts: string[] = [];
  if (a.accessory === 'headphones') {
    parts.push(`<path d="M23 41 C22 14 78 14 77 41" fill="none" stroke="#18181b" stroke-width="4" stroke-linecap="round"/>
      <rect x="19" y="37" width="8" height="16" rx="4" fill="#27272a" stroke="${a.accent}" stroke-width="1.3"/>
      <rect x="73" y="37" width="8" height="16" rx="4" fill="#27272a" stroke="${a.accent}" stroke-width="1.3"/>`);
  }
  if (a.accessory === 'earring') {
    parts.push(`<circle cx="25" cy="51" r="2.6" fill="none" stroke="#fde047" stroke-width="1.4"/>
      <circle cx="75" cy="51" r="2.6" fill="none" stroke="#fde047" stroke-width="1.4"/>`);
  }
  if (a.accessory === 'chain') {
    parts.push(`<path d="M38 71 Q50 86 62 71" fill="none" stroke="#fde047" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="50" cy="80" r="2.8" fill="#facc15" stroke="#854d0e" stroke-width="0.9"/>`);
  }
  return parts.join('');
}

function renderGlasses(a: AvatarDef): string {
  if (a.glasses === 'round') {
    return `<g fill="#ffffff" fill-opacity="0.1" stroke="#18181b" stroke-width="2.2">
      <circle cx="39.5" cy="44" r="7.5"/><circle cx="60.5" cy="44" r="7.5"/>
      <line x1="47" y1="44" x2="53" y2="44"/>
      <line x1="32" y1="42" x2="27" y2="41"/><line x1="68" y1="42" x2="73" y2="41"/>
    </g>`;
  }
  if (a.glasses === 'shades') {
    return `<g>
      <rect x="29.5" y="37.5" width="17.5" height="11.5" rx="3.5" fill="#09090b" stroke="${a.accent}" stroke-width="1.4"/>
      <rect x="53" y="37.5" width="17.5" height="11.5" rx="3.5" fill="#09090b" stroke="${a.accent}" stroke-width="1.4"/>
      <line x1="47" y1="42" x2="53" y2="42" stroke="#09090b" stroke-width="2.6"/>
      <line x1="32.5" y1="40.5" x2="38.5" y2="40.5" stroke="#fff" stroke-opacity="0.55" stroke-width="1.6" stroke-linecap="round"/>
      <line x1="56" y1="40.5" x2="62" y2="40.5" stroke="#fff" stroke-opacity="0.55" stroke-width="1.6" stroke-linecap="round"/>
    </g>`;
  }
  return '';
}

function renderMouth(a: AvatarDef): string {
  switch (a.mouth) {
    case 'grin':
      return `<path d="M40.5 55.5 Q50 64.5 59.5 55.5 Z" fill="#fff" stroke="#3f2618" stroke-width="1.8" stroke-linejoin="round"/>
        <line x1="43" y1="57.5" x2="57" y2="57.5" stroke="#d4d4d8" stroke-width="1"/>`;
    case 'smirk':
      return `<path d="M42.5 57 Q52 60.5 58.5 54" fill="none" stroke="#3f2618" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'flat':
      return `<line x1="43" y1="57" x2="57" y2="57" stroke="#3f2618" stroke-width="2.1" stroke-linecap="round"/>`;
    case 'smile':
    default:
      return `<path d="M42 56 Q50 62.5 58 56" fill="none" stroke="#3f2618" stroke-width="2.2" stroke-linecap="round"/>`;
  }
}

export interface AvatarRenderOptions {
  size?: number;
  isCzar?: boolean;
  isAway?: boolean;
  isWinner?: boolean;
  isThrowing?: boolean;
  hasMiniCards?: boolean;
  className?: string;
}

export function renderAvatarSvg(avatarId: string | undefined, opts: AvatarRenderOptions = {}): string {
  const a = getAvatar(avatarId);
  const size = opts.size ?? 72;
  const gid = `av-${a.id}`;
  const classes = ['avatar-fig'];
  if (opts.isAway) classes.push('away');
  if (opts.isWinner) classes.push('winner');
  if (opts.isThrowing) classes.push('throwing');
  if (opts.className) classes.push(opts.className);

  const crown = opts.isCzar
    ? `<g class="avatar-crown">
        <path d="M31 17 L35 3 L43.5 11.5 L50 1 L56.5 11.5 L65 3 L69 17 Z" fill="#ffd60a" stroke="#92400e" stroke-width="1.8" stroke-linejoin="round"/>
        <circle cx="50" cy="11" r="2.2" fill="#ef4444"/>
      </g>`
    : '';

  const miniCards = opts.hasMiniCards
    ? `<g class="avatar-mini-cards">
        <rect x="33" y="81" width="14" height="19" rx="2.2" fill="#fff" stroke="#a1a1aa" stroke-width="1.2" transform="rotate(-12 40 90)"/>
        <rect x="49" y="81" width="14" height="19" rx="2.2" fill="#fff" stroke="#a1a1aa" stroke-width="1.2" transform="rotate(10 56 90)"/>
      </g>`
    : '';

  return `<svg class="${classes.join(' ')}" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
    <defs>
      <radialGradient id="${gid}-skin" cx="44%" cy="32%" r="65%">
        <stop offset="0%" stop-color="${a.skin}"/>
        <stop offset="100%" stop-color="${a.skinShadow}"/>
      </radialGradient>
      <linearGradient id="${gid}-shirt" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="${a.shirt}"/>
        <stop offset="100%" stop-color="${a.shirtShadow}"/>
      </linearGradient>
      <linearGradient id="${gid}-hair" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="${a.hairHi}"/>
        <stop offset="45%" stop-color="${a.hair}"/>
        <stop offset="100%" stop-color="#0d0d10"/>
      </linearGradient>
    </defs>
    <g class="avatar-body">
      ${renderHairBack(a, gid)}
      <!-- Arms / Torso bust -->
      <path d="M10 100 C11 76 26 67 50 67 C74 67 89 76 90 100 Z" fill="url(#${gid}-shirt)" stroke="#000" stroke-opacity="0.35" stroke-width="1.2"/>
      <!-- Subtle jacket/hoodie folds -->
      <path d="M27 78 C24 85 22 93 22 100" stroke="#000" stroke-opacity="0.22" stroke-width="2" fill="none"/>
      <path d="M73 78 C76 85 78 93 78 100" stroke="#000" stroke-opacity="0.22" stroke-width="2" fill="none"/>
      <path d="M36 68 L50 84 L64 68" fill="none" stroke="${a.accent}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Neck + shadow -->
      <rect x="42.5" y="58" width="15" height="14" rx="5.5" fill="url(#${gid}-skin)" />
      <path d="M42.5 60 Q50 66 57.5 60 L57.5 65 Q50 70 42.5 65 Z" fill="#000" fill-opacity="0.16"/>
      <!-- Ears -->
      <circle cx="25.5" cy="45" r="5.5" fill="url(#${gid}-skin)" />
      <circle cx="74.5" cy="45" r="5.5" fill="url(#${gid}-skin)" />
      <!-- Head -->
      <rect x="26.5" y="18.5" width="47" height="47.5" rx="22.5" fill="url(#${gid}-skin)" stroke="#000" stroke-opacity="0.16" stroke-width="1"/>
      <!-- Overhead rim highlight -->
      <ellipse cx="50" cy="24" rx="14" ry="4" fill="#fff" fill-opacity="0.18"/>
      <!-- Cheek blush -->
      <ellipse cx="35" cy="51.5" rx="4.5" ry="2.2" fill="#f43f5e" fill-opacity="0.22"/>
      <ellipse cx="65" cy="51.5" rx="4.5" ry="2.2" fill="#f43f5e" fill-opacity="0.22"/>
      <!-- Eyebrows -->
      <path d="M34 36.5 Q39.5 34.5 44.5 36.5" stroke="${a.hair}" stroke-width="2.1" stroke-linecap="round" fill="none"/>
      <path d="M55.5 36.5 Q60.5 34.5 66 36.5" stroke="${a.hair}" stroke-width="2.1" stroke-linecap="round" fill="none"/>
      <!-- Eyes -->
      <g class="avatar-eyes">
        <circle cx="39.5" cy="44" r="3.3" fill="#18181b"/>
        <circle cx="60.5" cy="44" r="3.3" fill="#18181b"/>
        <circle cx="40.7" cy="42.6" r="1.15" fill="#fff"/>
        <circle cx="61.7" cy="42.6" r="1.15" fill="#fff"/>
      </g>
      <!-- Subtle nose -->
      <path d="M50 46 Q48.5 50 50.5 51" stroke="${a.skinShadow}" stroke-width="1.6" stroke-linecap="round" fill="none"/>
      ${renderGlasses(a)}
      ${renderMouth(a)}
      ${renderHairTop(a, gid)}
      ${renderAccessories(a)}
      ${crown}
      ${miniCards}
    </g>
  </svg>`;
}

/**
 * First-person POV hand & forearm SVG matching the player's avatar skin tone and sleeve color.
 */
export function renderPovHandSvg(avatarId: string | undefined, side: 'left' | 'right'): string {
  const a = getAvatar(avatarId);
  const gid = `hand-${a.id}-${side}`;
  const flip = side === 'right' ? 'transform="translate(120, 0) scale(-1, 1)"' : '';

  return `<svg class="pov-hand-svg pov-hand-${side}" viewBox="0 0 120 175" aria-hidden="true">
    <defs>
      <linearGradient id="${gid}-skin" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${a.skin}"/>
        <stop offset="100%" stop-color="${a.skinShadow}"/>
      </linearGradient>
      <linearGradient id="${gid}-sleeve" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${a.shirt}"/>
        <stop offset="100%" stop-color="${a.shirtShadow}"/>
      </linearGradient>
    </defs>
    <g ${flip}>
      <!-- Forearm / sleeve -->
      <path d="M-4 176 L26 112 L72 126 L56 176 Z" fill="url(#${gid}-sleeve)" stroke="#000" stroke-opacity="0.35" stroke-width="1.5"/>
      <path d="M25 112 L73 126 L68 136 L20 122 Z" fill="${a.accent}" fill-opacity="0.85"/>
      <!-- Wrist & Palm -->
      <path d="M28 113 C26 92 38 72 56 68 C70 65 82 70 86 80 L71 124 Z" fill="url(#${gid}-skin)" stroke="#000" stroke-opacity="0.22" stroke-width="1.2"/>
      <!-- Curled fingers gripping card edge -->
      <rect x="64" y="54" width="24" height="14" rx="7" transform="rotate(-12 76 61)" fill="url(#${gid}-skin)" stroke="#000" stroke-opacity="0.22" stroke-width="1.1"/>
      <rect x="70" y="68" width="24" height="13" rx="6.5" transform="rotate(-4 82 74.5)" fill="url(#${gid}-skin)" stroke="#000" stroke-opacity="0.22" stroke-width="1.1"/>
      <rect x="71" y="82" width="22" height="12.5" rx="6" transform="rotate(4 82 88)" fill="url(#${gid}-skin)" stroke="#000" stroke-opacity="0.22" stroke-width="1.1"/>
      <!-- Thumb reaching up -->
      <path d="M52 72 C56 50 74 44 82 52 C88 58 84 74 70 78 Z" fill="url(#${gid}-skin)" stroke="#000" stroke-opacity="0.24" stroke-width="1.2"/>
      <!-- Subtle thumb nail -->
      <ellipse cx="76" cy="54" rx="4.5" ry="3.2" transform="rotate(-24 76 54)" fill="#fff" fill-opacity="0.35"/>
      <!-- Knuckle crease -->
      <path d="M46 92 Q56 88 64 94" fill="none" stroke="${a.skinShadow}" stroke-width="1.6" stroke-linecap="round" stroke-opacity="0.7"/>
    </g>
  </svg>`;
}
