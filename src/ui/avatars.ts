export interface AvatarDef {
  id: string;
  label: string;
  skin: string;
  hair: string;
  hairStyle: 'short' | 'mohawk' | 'long' | 'bun' | 'slick' | 'curly' | 'beanie' | 'bob';
  shirt: string;
  accent: string;
  glasses?: 'round' | 'shades' | 'none';
  mouth: 'smile' | 'smirk' | 'grin' | 'flat';
}

export const DEFAULT_AVATAR_ID = 'chill';

export const AVATARS: AvatarDef[] = [
  {
    id: 'chill',
    label: 'Chill',
    skin: '#f1c6a7',
    hair: '#3b2618',
    hairStyle: 'short',
    shirt: '#2563eb',
    accent: '#93c5fd',
    glasses: 'none',
    mouth: 'smile',
  },
  {
    id: 'punk',
    label: 'Punk',
    skin: '#f6d5c0',
    hair: '#e11d48',
    hairStyle: 'mohawk',
    shirt: '#18181b',
    accent: '#fb7185',
    glasses: 'none',
    mouth: 'smirk',
  },
  {
    id: 'goth',
    label: 'Goth',
    skin: '#f3e5df',
    hair: '#111115',
    hairStyle: 'long',
    shirt: '#2e1065',
    accent: '#c084fc',
    glasses: 'none',
    mouth: 'flat',
  },
  {
    id: 'nerd',
    label: 'Nerd',
    skin: '#d9a07b',
    hair: '#2b1b12',
    hairStyle: 'curly',
    shirt: '#0f766e',
    accent: '#5eead4',
    glasses: 'round',
    mouth: 'grin',
  },
  {
    id: 'vip',
    label: 'VIP',
    skin: '#8d5a3b',
    hair: '#141418',
    hairStyle: 'slick',
    shirt: '#b45309',
    accent: '#fde047',
    glasses: 'shades',
    mouth: 'smirk',
  },
  {
    id: 'chaos',
    label: 'Chaos',
    skin: '#c6865e',
    hair: '#f97316',
    hairStyle: 'bun',
    shirt: '#be123c',
    accent: '#fdba74',
    glasses: 'none',
    mouth: 'grin',
  },
  {
    id: 'cozy',
    label: 'Cozy',
    skin: '#f4d1b6',
    hair: '#6b4226',
    hairStyle: 'beanie',
    shirt: '#166534',
    accent: '#86efac',
    glasses: 'none',
    mouth: 'smile',
  },
  {
    id: 'retro',
    label: 'Retro',
    skin: '#e0ad89',
    hair: '#7c2d12',
    hairStyle: 'bob',
    shirt: '#7e22ce',
    accent: '#f0abfc',
    glasses: 'shades',
    mouth: 'smile',
  },
];

function getAvatar(id?: string): AvatarDef {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}

function renderHairBack(a: AvatarDef): string {
  if (a.hairStyle === 'long') {
    return `<path d="M22 40 C20 62 21 78 24 84 L76 84 C79 78 80 62 78 40 Z" fill="${a.hair}" />`;
  }
  if (a.hairStyle === 'bob') {
    return `<path d="M22 38 C21 58 24 68 30 70 L70 70 C76 68 79 58 78 38 Z" fill="${a.hair}" />`;
  }
  if (a.hairStyle === 'bun') {
    return `<circle cx="50" cy="14" r="11" fill="${a.hair}" />`;
  }
  return '';
}

function renderHairTop(a: AvatarDef): string {
  switch (a.hairStyle) {
    case 'mohawk':
      return `<path d="M41 25 C40 12 45 6 50 5 C55 6 60 12 59 25 Z" fill="${a.hair}" /><path d="M36 28 C44 21 56 21 64 28" stroke="${a.hair}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    case 'slick':
      return `<path d="M26 36 C25 18 39 14 55 15 C66 16 74 22 74 36 C68 25 36 23 26 36 Z" fill="${a.hair}" />`;
    case 'curly':
      return `<g fill="${a.hair}">
        <circle cx="32" cy="27" r="8"/><circle cx="43" cy="20" r="9"/>
        <circle cx="57" cy="20" r="9"/><circle cx="68" cy="27" r="8"/>
        <circle cx="28" cy="36" r="6"/><circle cx="72" cy="36" r="6"/>
      </g>`;
    case 'beanie':
      return `<path d="M24 36 C24 16 76 16 76 36 Z" fill="${a.accent}" />
        <rect x="22" y="30" width="56" height="9" rx="4.5" fill="${a.shirt}" stroke="#000" stroke-opacity="0.2" stroke-width="1"/>
        <circle cx="50" cy="14" r="5" fill="${a.accent}"/>`;
    case 'long':
    case 'bob':
    case 'bun':
      return `<path d="M25 37 C26 19 42 15 50 15 C58 15 74 19 75 37 C68 27 56 24 50 24 C44 24 32 27 25 37 Z" fill="${a.hair}" />`;
    case 'short':
    default:
      return `<path d="M26 37 C25 19 37 15 50 15 C63 15 75 19 74 37 C70 27 60 24 50 24 C40 24 30 27 26 37 Z" fill="${a.hair}" />`;
  }
}

function renderGlasses(a: AvatarDef): string {
  if (a.glasses === 'round') {
    return `<g fill="none" stroke="#18181b" stroke-width="2.4">
      <circle cx="40" cy="44" r="7.5"/><circle cx="60" cy="44" r="7.5"/>
      <line x1="47.5" y1="44" x2="52.5" y2="44"/>
    </g>`;
  }
  if (a.glasses === 'shades') {
    return `<g>
      <rect x="30" y="38" width="17" height="11" rx="3.5" fill="#09090b" stroke="${a.accent}" stroke-width="1.4"/>
      <rect x="53" y="38" width="17" height="11" rx="3.5" fill="#09090b" stroke="${a.accent}" stroke-width="1.4"/>
      <line x1="47" y1="42" x2="53" y2="42" stroke="#09090b" stroke-width="2.5"/>
      <line x1="33" y1="41" x2="39" y2="41" stroke="#fff" stroke-opacity="0.45" stroke-width="1.5" stroke-linecap="round"/>
      <line x1="56" y1="41" x2="62" y2="41" stroke="#fff" stroke-opacity="0.45" stroke-width="1.5" stroke-linecap="round"/>
    </g>`;
  }
  return '';
}

function renderMouth(a: AvatarDef): string {
  switch (a.mouth) {
    case 'grin':
      return `<path d="M41 56 Q50 64 59 56 Z" fill="#fff" stroke="#3f2618" stroke-width="1.8" stroke-linejoin="round"/>`;
    case 'smirk':
      return `<path d="M43 57 Q52 60 58 54" fill="none" stroke="#3f2618" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'flat':
      return `<line x1="43" y1="57" x2="57" y2="57" stroke="#3f2618" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'smile':
    default:
      return `<path d="M42 56 Q50 62 58 56" fill="none" stroke="#3f2618" stroke-width="2.2" stroke-linecap="round"/>`;
  }
}

export interface AvatarRenderOptions {
  size?: number;
  isCzar?: boolean;
  isAway?: boolean;
  isWinner?: boolean;
  isThrowing?: boolean;
  className?: string;
}

export function renderAvatarSvg(avatarId: string | undefined, opts: AvatarRenderOptions = {}): string {
  const a = getAvatar(avatarId);
  const size = opts.size ?? 72;
  const classes = ['avatar-fig'];
  if (opts.isAway) classes.push('away');
  if (opts.isWinner) classes.push('winner');
  if (opts.isThrowing) classes.push('throwing');
  if (opts.className) classes.push(opts.className);

  const crown = opts.isCzar
    ? `<g class="avatar-crown">
        <path d="M32 16 L36 4 L44 12 L50 2 L56 12 L64 4 L68 16 Z" fill="#ffd60a" stroke="#92400e" stroke-width="1.8" stroke-linejoin="round"/>
      </g>`
    : '';

  return `<svg class="${classes.join(' ')}" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
    <g class="avatar-body">
      ${renderHairBack(a)}
      <!-- Shoulders / Torso -->
      <path d="M16 100 C16 74 30 67 50 67 C70 67 84 74 84 100 Z" fill="${a.shirt}" />
      <path d="M39 68 L50 82 L61 68" fill="none" stroke="${a.accent}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Neck -->
      <rect x="43" y="59" width="14" height="12" rx="5" fill="${a.skin}" />
      <!-- Ears -->
      <circle cx="26" cy="45" r="5.5" fill="${a.skin}" />
      <circle cx="74" cy="45" r="5.5" fill="${a.skin}" />
      <!-- Head -->
      <rect x="27" y="19" width="46" height="47" rx="22" fill="${a.skin}" />
      <!-- Blush -->
      <ellipse cx="35" cy="52" rx="4.5" ry="2.2" fill="#f43f5e" fill-opacity="0.22"/>
      <ellipse cx="65" cy="52" rx="4.5" ry="2.2" fill="#f43f5e" fill-opacity="0.22"/>
      <!-- Eyes -->
      <g class="avatar-eyes">
        <circle cx="40" cy="44" r="3.2" fill="#18181b"/>
        <circle cx="60" cy="44" r="3.2" fill="#18181b"/>
        <circle cx="41" cy="42.8" r="1" fill="#fff"/>
        <circle cx="61" cy="42.8" r="1" fill="#fff"/>
      </g>
      ${renderGlasses(a)}
      ${renderMouth(a)}
      ${renderHairTop(a)}
      ${crown}
    </g>
  </svg>`;
}
