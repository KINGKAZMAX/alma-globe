import { createContext, useContext } from 'react';

export type Lang = 'zh' | 'en';

// 全部界面文案（zh/en）。key 用点号分层，vars 用 {name} 插值。
const DICT: Record<string, [string, string]> = {
  // 顶栏
  'brand.sub': ['母校星球 · 点亮你的青春', 'Alma Globe · light up your youth'],
  'brand.searchPlaceholder': ['搜索全世界的学校…', 'Search schools worldwide…'],
  'nav.login': ['登录 / 注册', 'Sign in'],
  'nav.logout': ['退出', 'Sign out'],
  'nav.lightUp': ['＋ 点亮我的学校', '＋ Light up my school'],
  'nav.leaderboard': ['🏆 热校榜', '🏆 Top Schools'],
  'nav.profile': ['我的主页', 'My page'],
  'stats.users': ['人', ' people'],
  'stats.schoolsLit': ['校已点亮', ' schools lit'],
  'stats.countries': ['国', ' countries'],
  'stats.stories': ['故事', ' stories'],
  'stats.capsules': ['颗胶囊', ' capsules'],

  // 地球区
  'globe.loading': ['正在载入全世界的学校…', 'Loading schools worldwide…'],
  'globe.legendLit': ['金点：已点亮学校', 'Gold: lit schools'],
  'globe.legendArc': ['弧线：求学轨迹', 'Arcs: study journeys'],
  'globe.legendHint': ['点击地球上的学校查看详情 · 拖动旋转', 'Click a school on the globe · drag to rotate'],
  'globe.loadTypeFail': ['加载{type}数据失败', 'Failed to load {type} data'],

  // 通用
  'common.cancel': ['取消', 'Cancel'],
  'common.delete': ['删除', 'Delete'],
  'common.submit': ['提交中…', 'Submitting…'],
  'common.loading': ['加载中…', 'Loading…'],
  'common.empty': ['暂无内容', 'Nothing here yet'],
  'common.close': ['×', '×'],

  // 认证
  'auth.registerTitle': ['加入 ALMA · 母校星球', 'Join ALMA'],
  'auth.loginTitle': ['登录 ALMA', 'Sign in to ALMA'],
  'auth.nickname': ['昵称（全站唯一）', 'Nickname (unique)'],
  'auth.nicknamePh': ['你的名字', 'Your name'],
  'auth.password': ['密码（至少 4 位，仅用于本站）', 'Password (min 4 chars, site-only)'],
  'auth.registerBtn': ['注册并开始点亮', 'Register & light up'],
  'auth.loginBtn': ['登录', 'Sign in'],
  'auth.hasAccount': ['已有账号？', 'Already registered?'],
  'auth.loginLink': ['直接登录', 'Sign in'],
  'auth.noAccount': ['还没有账号？', 'No account yet?'],
  'auth.registerLink': ['注册一个', 'Register'],
  'auth.welcome': ['欢迎，{name}！去点亮你的学校吧', 'Welcome, {name}! Go light up your school'],
  'auth.loggedOut': ['已退出登录', 'Signed out'],
  'auth.loginFirst': ['请先登录', 'Please sign in first'],

  // 登记
  'enroll.title': ['登记我的学校', 'Register my school'],
  'enroll.selected': ['已选学校', 'Selected school'],
  'enroll.reselect': ['重选', 'Change'],
  'enroll.pickLabel': ['搜索并选择学校（支持中文 / 英文 / 本地语言）', 'Search a school (Chinese / English / local names)'],
  'enroll.classYear': ['哪一届（毕业年份，如 2015）', 'Class year (graduation, e.g. 2015)'],
  'enroll.role': ['身份', 'Role'],
  'enroll.startYear': ['入学年份（可选）', 'Start year (optional)'],
  'enroll.endYear': ['离开年份（可选）', 'End year (optional)'],
  'enroll.note': ['一句话备注（可选）', 'One-line note (optional)'],
  'enroll.notePh': ['比如：3 班 / 篮球队 / 社团联合会…', 'e.g. Class 3 / basketball team…'],
  'enroll.pickSchool': ['请先选择一所学校', 'Pick a school first'],
  'enroll.done': ['学校已点亮 🌍', 'School lit up 🌍'],
  'enroll.hint': [
    '登记后，这所学校将在地球上被你点亮；有 2 所以上学校时，会自动生成你的求学轨迹弧线。',
    'Once registered, the school lights up on the globe. Two or more schools automatically draw your journey arcs.',
  ],
  'enroll.student': ['学生', 'Student'],
  'enroll.teacher': ['教师', 'Teacher'],
  'enroll.staff': ['职工', 'Staff'],

  // 故事
  'story.title': ['写下一段校园故事', 'Write a campus story'],
  'story.school': ['发生在哪所学校', 'Which school is it about'],
  'story.pickFirst': ['（请先登记你的学校）', '(Register a school first)'],
  'story.storyTitle': ['标题', 'Title'],
  'story.titlePh': ['比如：高三晚自习停电的那个夜晚', 'e.g. The night the power went out'],
  'story.yearTag': ['年份标签', 'Year tag'],
  'story.content': ['故事内容', 'Your story'],
  'story.contentPh': [
    '教室、操场、食堂、某个人、某次考试、某场雨……写下来，它就被世界记住了。',
    'Classrooms, playgrounds, cafeterias, someone, an exam, a rain… write it down and the world remembers.',
  ],
  'story.publish': ['发布故事', 'Publish'],
  'story.published': ['故事已发布 ✨', 'Story published ✨'],

  // 学校面板
  'panel.alumni': ['校友', 'Alumni'],
  'panel.alumniEmpty': ['还没有人登记，来做第一个点亮它的人。', 'No one yet — be the first to light it up.'],
  'panel.classOf': ['{year} 届', 'Class of {year}'],
  'panel.unknownYear': ['未知届', 'Unknown year'],
  'panel.stories': ['这里的故事', 'Stories here'],
  'panel.noStories': ['还没有故事。', 'No stories yet.'],
  'panel.iWasHere': ['我也在这里', 'I was here too'],
  'panel.writeStory': ['为它写故事', 'Write a story'],
  'panel.wall': ['留言墙', 'Message wall'],
  'panel.wallPh': ['给这所学校留一句话…', 'Leave a message for this school…'],
  'panel.wallSend': ['发送', 'Post'],
  'panel.wallEmpty': ['留言墙还空着，写下第一句吧。', 'The wall is empty — write the first line.'],
  'panel.capsules': ['时间胶囊', 'Time capsules'],
  'panel.capsuleCount': ['{n} 颗已埋下', '{n} buried'],
  'panel.capsuleLocked': ['🔒 {days} 天后开启', '🔒 opens in {days} days'],
  'panel.capsuleOpen': ['已开启', 'Opened'],
  'panel.capsuleEmpty': ['还没有胶囊。', 'No capsules yet.'],
  'panel.buryCapsule': ['埋一颗胶囊', 'Bury one'],
  'panel.capsuleDone': ['胶囊已埋下，到期自动开启 ⏳', 'Capsule buried — it opens on time ⏳'],
  'panel.schoolMissing': ['学校未收录，可尝试搜索其他名称', 'School not found, try another name'],

  // 时间胶囊弹窗
  'capsule.title': ['埋下一颗时间胶囊', 'Bury a time capsule'],
  'capsule.intro': [
    '写给未来的自己或后来的学弟学妹：选定开启日期，在此之前谁也看不到内容，到期自动开启。',
    'Write to the future — yourself or juniors yet to come. Pick an open date; until then no one can read it.',
  ],
  'capsule.openAt': ['开启日期', 'Opens on'],
  'capsule.openAtHint': ['至少 30 天后，最远 50 年', 'At least 30 days from now, up to 50 years'],
  'capsule.bury': ['埋下胶囊', 'Bury it'],
  'capsule.mine': ['我的时间胶囊', 'My time capsules'],

  // 热校榜
  'leaderboard.title': ['全球热校榜', 'Global Top Schools'],
  'leaderboard.empty': ['还没有学校被点亮，去点亮第一所！', 'No schools lit yet — light the first one!'],
  'leaderboard.rank': ['第 {n} 名', 'No. {n}'],
  'leaderboard.litBy': ['{n} 人点亮', '{n} lit'],

  // 个人主页
  'profile.journey': ['求学轨迹（{n} 所学校）', 'Journey ({n} schools)'],
  'profile.noEnroll': ['还没有登记学校。', 'No schools registered yet.'],
  'profile.replay': ['▶ 在地球上重播这段求学轨迹', '▶ Replay this journey on the globe'],
  'profile.replaying': ['正在重播 {n} 段求学轨迹…', 'Replaying {n} stops…'],
  'profile.stories': ['TA 的故事', 'Stories'],
  'profile.myStories': ['我的故事', 'My stories'],
  'profile.noStories': ['还没有写下故事。', 'No stories yet.'],
  'profile.deleteEnroll': ['删除这段经历', 'Delete this entry'],
  'profile.enrollDeleted': ['已删除这段经历', 'Entry deleted'],
  'profile.storyDeleted': ['故事已删除', 'Story deleted'],
  'profile.present': ['今', 'now'],

  // 搜索
  'search.searching': ['搜索中…', 'Searching…'],
  'search.none': ['没有找到「{q}」，换个关键词试试', 'Nothing found for "{q}", try another keyword'],
  'search.lit': ['{n} 人', '{n}'],
};

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const entry = DICT[key];
  let s = entry ? (lang === 'zh' ? entry[0] : entry[1]) : key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export const I18nContext = createContext<I18n>({
  lang: 'zh',
  setLang: () => {},
  t: (key) => translate('zh', key),
});

export const useI18n = () => useContext(I18nContext);

export function detectLang(): Lang {
  const saved = localStorage.getItem('wc_lang');
  if (saved === 'zh' || saved === 'en') return saved;
  return navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}
