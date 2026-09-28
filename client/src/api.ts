import { detectLang, translate } from './i18n';
import { Enrollment, School, Stats, Story, Trajectory, User, WallMessage, TimeCapsule } from './types';

const TOKEN_KEY = 'wc_token';

// localStorage 在隐私模式 / 被禁用时会直接抛异常，探测失败则降级为内存存储，避免白屏
const store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = (() => {
  try {
    const probe = '__wc_store_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    const mem = new Map<string, string>();
    return {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, String(v));
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };
  }
})();

export const getToken = () => store.getItem(TOKEN_KEY) ?? '';
export const setToken = (t: string) => store.setItem(TOKEN_KEY, t);
export const clearToken = () => store.removeItem(TOKEN_KEY);

interface AuthRes {
  token: string;
  user: User;
}
interface MeRes {
  user: User | null;
  enrollments: Enrollment[];
  stories: Story[];
}
export interface SchoolRes {
  school: School;
  members: {
    user_id: number;
    class_year: number | null;
    role: string;
    start_year: number | null;
    end_year: number | null;
    note: string;
    nickname: string;
  }[];
  stories: Story[];
}

// 带 HTTP 状态码的请求异常，调用方可据 status 区分 401/403/4xx/5xx 等
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const REQUEST_TIMEOUT_MS = 15000;

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(options.headers as object) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(path, { ...options, headers, signal: controller.signal });
  } catch (e) {
    // 网络层异常：断网/超时（AbortError）或请求被浏览器拦截（TypeError），统一转成可读的中文提示
    if (e instanceof TypeError || (e instanceof DOMException && e.name === 'AbortError')) {
      throw new Error(translate(detectLang(), 'common.netFail'));
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      (data as { error?: string }).error || translate(detectLang(), 'common.requestFail', { status: res.status }),
      res.status
    );
  }
  return data as T;
}

// 服务端登出（使 token 失效）；本地清理仍由 clearToken 负责
export const authLogout = () => request('/api/auth/logout', { method: 'POST' });

export const api = {
  register: (nickname: string, password: string) =>
    request<AuthRes>('/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname, password }) }),
  login: (nickname: string, password: string) =>
    request<AuthRes>('/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname, password }) }),
  me: () => request<MeRes>('/api/me'),
  user: (id: number) => request<MeRes & { user: User }>(`/api/users/${id}`),
  searchSchools: (q: string) => request<{ results: School[] }>(`/api/schools/search?q=${encodeURIComponent(q)}`),
  school: (qid: string) => request<SchoolRes>(`/api/schools/${qid}`),
  // 取视野范围内（bbox：南/西/北/东）的学校，可按类型过滤
  bbox: (s: number, w: number, n: number, e: number, types: string[] = []) => {
    const qs = new URLSearchParams({ s: String(s), w: String(w), n: String(n), e: String(e) });
    if (types.length) qs.set('types', types.join(','));
    return request<{ schools: School[] }>(`/api/schools/bbox?${qs.toString()}`);
  },
  addEnrollment: (body: object) =>
    request<{ id: number }>('/api/enrollments', { method: 'POST', body: JSON.stringify(body) }),
  deleteEnrollment: (id: number) => request<{ ok: boolean }>(`/api/enrollments/${id}`, { method: 'DELETE' }),
  stories: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request<{ stories: Story[] }>(`/api/stories${qs ? `?${qs}` : ''}`);
  },
  addStory: (body: object) => request<{ id: number }>('/api/stories', { method: 'POST', body: JSON.stringify(body) }),
  deleteStory: (id: number) => request<{ ok: boolean }>(`/api/stories/${id}`, { method: 'DELETE' }),
  stats: () => request<Stats>('/api/stats'),
  litSchools: () => request<{ schools: School[] }>('/api/globe/lit'),
  network: () => request<{ trajectories: Trajectory[]; classEdges: { school_qid: string; class_year: number; cnt: number }[] }>('/api/network'),
  wall: (schoolQid: string) => request<{ messages: WallMessage[] }>(`/api/wall?school_qid=${encodeURIComponent(schoolQid)}`),
  postWall: (schoolQid: string, content: string) =>
    request<{ id: number }>('/api/wall', { method: 'POST', body: JSON.stringify({ school_qid: schoolQid, content }) }),
  deleteWall: (id: number) => request<{ ok: boolean }>(`/api/wall/${id}`, { method: 'DELETE' }),
  capsules: (schoolQid: string) => request<{ capsules: TimeCapsule[] }>(`/api/capsules?school_qid=${encodeURIComponent(schoolQid)}`),
  myCapsules: () => request<{ capsules: TimeCapsule[] }>('/api/capsules?mine=1'),
  addCapsule: (body: object) =>
    request<{ id: number }>('/api/capsules', { method: 'POST', body: JSON.stringify(body) }),
  deleteCapsule: (id: number) => request<{ ok: boolean }>(`/api/capsules/${id}`, { method: 'DELETE' }),
  leaderboard: () => request<{ schools: School[] }>('/api/leaderboard'),
};
