import { Enrollment, School, Stats, Story, Trajectory, User, WallMessage, TimeCapsule } from './types';

const TOKEN_KEY = 'wc_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? '';
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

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

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(options.headers as object) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `请求失败 (${res.status})`);
  return data as T;
}

export const api = {
  register: (nickname: string, password: string) =>
    request<AuthRes>('/api/auth/register', { method: 'POST', body: JSON.stringify({ nickname, password }) }),
  login: (nickname: string, password: string) =>
    request<AuthRes>('/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname, password }) }),
  me: () => request<MeRes>('/api/me'),
  user: (id: number) => request<MeRes & { user: User }>(`/api/users/${id}`),
  searchSchools: (q: string) => request<{ results: School[] }>(`/api/schools/search?q=${encodeURIComponent(q)}`),
  school: (qid: string) => request<SchoolRes>(`/api/schools/${qid}`),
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
