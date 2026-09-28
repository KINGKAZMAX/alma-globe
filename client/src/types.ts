export type TypeBucket =
  | 'university'
  | 'college'
  | 'high'
  | 'secondary'
  | 'middle'
  | 'primary'
  | 'kindergarten'
  | 'school';

export const TYPE_ZH: Record<TypeBucket, string> = {
  university: '大学',
  college: '学院',
  high: '高中',
  secondary: '中学',
  middle: '初中',
  primary: '小学',
  kindergarten: '幼儿园',
  school: '学校',
};

export const TYPE_EN: Record<TypeBucket, string> = {
  university: 'University',
  college: 'College',
  high: 'High School',
  secondary: 'Secondary',
  middle: 'Middle',
  primary: 'Primary',
  kindergarten: 'Kindergarten',
  school: 'School',
};

export function typeLabel(lang: 'zh' | 'en', bucket: TypeBucket | string | undefined): string {
  if (!bucket) return '';
  return lang === 'zh' ? (TYPE_ZH[bucket as TypeBucket] ?? '') : (TYPE_EN[bucket as TypeBucket] ?? '');
}

export function roleLabel(lang: 'zh' | 'en', role: string): string {
  const zh: Record<string, string> = { student: '学生', teacher: '教师', staff: '职工' };
  const en: Record<string, string> = { student: 'Student', teacher: 'Teacher', staff: 'Staff' };
  return (lang === 'zh' ? zh : en)[role] ?? role;
}

export function countryName(
  lang: 'zh' | 'en',
  s: { country_zh?: string | null; country_en?: string | null; country?: string }
): string {
  if (lang === 'zh') return s.country_zh || s.country_en || s.country || '';
  return s.country_en || s.country_zh || s.country || '';
}

export const TYPE_COLORS: Record<TypeBucket, string> = {
  university: '#5b8ff9',
  college: '#7aa6ff',
  high: '#9d7bff',
  secondary: '#b58cff',
  middle: '#c98cff',
  primary: '#6ee7ff',
  kindergarten: '#ffd166',
  school: '#6b7fa8',
};

export interface Country {
  iso: string;
  zh: string;
  en: string;
}

export interface School {
  qid: string;
  name_zh: string;
  name_en: string;
  name_native: string;
  country: string;
  country_zh?: string;
  country_en?: string;
  type: TypeBucket;
  lat: number;
  lng: number;
  lit_count: number;
}

export interface User {
  id: number;
  nickname: string;
  bio: string;
  created_at: string;
}

export interface Enrollment {
  id: number;
  user_id: number;
  school_qid: string;
  class_year: number | null;
  role: string;
  start_year: number | null;
  end_year: number | null;
  note: string;
  name_zh?: string;
  name_en?: string;
  name_native?: string;
  country?: string;
  type?: TypeBucket;
  lat?: number;
  lng?: number;
}

export interface Story {
  id: number;
  user_id: number;
  school_qid: string;
  title: string;
  content: string;
  year_tag: string;
  created_at: string;
  nickname?: string;
  name_zh?: string;
  name_en?: string;
}

export interface TrajectorySeg {
  school_qid: string;
  class_year: number | null;
  start_year: number | null;
  end_year: number | null;
  lat: number;
  lng: number;
  name_zh: string;
  name_en: string;
}

export interface Trajectory {
  userId: number;
  nickname: string;
  segs: TrajectorySeg[];
}

export interface Stats {
  schools_total: number;
  schools_lit: number;
  countries_lit: number;
  users: number;
  stories: number;
  capsules: number;
}

export interface GlobePoint {
  q: string; // QID（总览网格点为 ov- 前缀）
  la: number;
  lo: number;
  t: TypeBucket;
  lit?: number; // 点亮人数
  name?: string; // 已点亮学校的中英文名
  cnt?: number; // 总览网格点：该格学校数
}

export interface WallMessage {
  id: number;
  school_qid: string;
  user_id: number;
  content: string;
  created_at: string;
  nickname?: string;
}

export interface TimeCapsule {
  id: number;
  user_id: number;
  nickname?: string;
  school_qid: string;
  school_name_zh?: string;
  school_name_en?: string;
  title: string;
  content: string | null;
  open_at: string;
  created_at: string;
  locked: boolean;
  days_left: number;
}

// 按语言取学校显示名：zh 优先中文名，en 优先英文名，缺失时回退 native 再回退另一语言
export function schoolName(
  s: { name_zh?: string; name_en?: string; name_native?: string },
  lang: 'zh' | 'en' = 'zh'
): string {
  if (lang === 'en') return s.name_en || s.name_native || s.name_zh || '';
  return s.name_zh || s.name_native || s.name_en || '';
}

export function flagEmoji(iso: string): string {
  if (!iso || iso.length !== 2 || !/^[A-Za-z]{2}$/.test(iso)) return '🏳️';
  return String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)));
}

// 根据 QID 哈希取调色板颜色（保持每个用户的轨迹颜色稳定）
const PALETTE = [
  ['#6ee7ff', '#3b82f6'],
  ['#ffd166', '#ff8c42'],
  ['#a78bfa', '#ec4899'],
  ['#34d399', '#14b8a6'],
  ['#f472b6', '#fb7185'],
  ['#facc15', '#84cc16'],
];
export function userColor(id: number): [string, string] {
  const h = Math.abs(Math.sin(id * 12.9898) * 43758.5453) % 1;
  return PALETTE[Math.floor(h * PALETTE.length) % PALETTE.length] as [string, string];
}
