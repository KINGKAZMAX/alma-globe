#!/usr/bin/env node
/**
 * seed.mjs — 生成虚构演示用户：求学经历（部分多校 → 轨迹弧线）+ 校园故事
 * 可重复运行（已存在的昵称会跳过；留言墙按 user+school+content 判重）。
 * 密码取环境变量 SEED_PASSWORD，未设置时默认 campus2026（仅限本地演示）。
 * 学校通过候选名列表匹配（精确 zh/en → LIKE 取最短命中），匹配失败会告警跳过。
 */
import { createRequire } from 'node:module';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const bcrypt = require('bcryptjs');
const { db } = await import('../server/src/db.js');

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'campus2026';
if (!process.env.SEED_PASSWORD) {
  console.warn('[提示] 未设置 SEED_PASSWORD，使用默认演示密码；生产环境请务必先设置 SEED_PASSWORD 环境变量。');
}
const PW = bcrypt.hashSync(SEED_PASSWORD, 10);

function resolveSchool(candidates) {
  for (const name of candidates) {
    const exact = db
      .prepare('SELECT qid FROM schools WHERE name_zh = ? OR name_en = ? OR name_native = ?')
      .get(name, name, name);
    if (exact) return exact.qid;
  }
  for (const name of candidates) {
    // LIKE 命中取「中文名+英文名总长最短」的一条，避免被超长校名/泛称抢走
    const like = db
      .prepare(
        `SELECT qid FROM schools WHERE name_zh LIKE ? OR name_en LIKE ?
         ORDER BY length(coalesce(name_zh, '')) + length(coalesce(name_en, '')) ASC
         LIMIT 1`
      )
      .get(`%${name}%`, `%${name}%`);
    if (like) return like.qid;
  }
  return null;
}

// schools: 候选名数组（可含起止年份）；stories: schoolIndex + title/content/year
const USERS = [
  {
    nick: '陈晓禾', bio: '从衡水到清华，一路向北',
    schools: [
      { names: ['衡水中学', '河北衡水中学', 'Hengshui High School'], year: 2012, start: 2009, end: 2012 },
      { names: ['清华大学', 'Tsinghua University'], year: 2016, start: 2012, end: 2016 },
    ],
    stories: [
      { si: 0, title: '五点半的跑操铃', year: '2011', content: '冬天五点半，天还是黑的，全校几千人在操场上跑步，呼出的白气连成一片。那时觉得苦，现在想起来的全是热气腾腾的青春。' },
      { si: 1, title: '紫荆公寓的第一场雪', year: '2012', content: '来北京的第一年，在紫荆公寓楼下看见了真正的雪。室友是广东人，比我还激动，我们俩在楼下堆了个歪歪扭扭的雪人。' },
    ],
  },
  {
    nick: 'Lucas Meyer', bio: 'TUM → MIT',
    schools: [
      { names: ['Technical University of Munich', 'Technische Universität München'], year: 2018, start: 2014, end: 2018 },
      { names: ['Massachusetts Institute of Technology'], year: 2022, start: 2019, end: 2022 },
    ],
    stories: [
      { si: 1, title: 'The Infinite Corridor at 2am', year: '2020', content: 'Problem set due at 9am. Walking the Infinite Corridor at 2am, I ran into three classmates carrying the same textbook. We finished it together in Lobby 10. Some friendships are forged in deadlines.' },
    ],
  },
  {
    nick: 'Emma Carter', bio: 'Exeter → Harvard',
    schools: [
      { names: ['Phillips Exeter Academy'], year: 2015, start: 2011, end: 2015 },
      { names: ['Harvard University'], year: 2019, start: 2015, end: 2019 },
    ],
    stories: [
      { si: 0, title: 'Harkness Table debates', year: '2014', content: 'Twelve of us around an oval table, arguing about the French Revolution until dinner. Exeter taught me that the smartest person in the room is the room itself.' },
    ],
  },
  {
    nick: '田中悠介', bio: '東大からオックスフォードへ',
    schools: [
      { names: ['東京大学', 'University of Tokyo'], year: 2017, start: 2013, end: 2017 },
      { names: ['University of Oxford'], year: 2019, start: 2017, end: 2019 },
    ],
    stories: [
      { si: 0, title: '五月祭の屋台', year: '2015', content: '五月祭でサークルの屋台をやった。焼きそばを焼きすぎて教官に怒られたけど、夕方のシンガーソングライターのライブが最高だった。' },
      { si: 1, title: 'First formal hall', year: '2018', content: 'ガウンを着てキャンドルライトのホールで晩餐。500年前の伝統の中にいる自分が少し信じられなかった。' },
    ],
  },
  {
    nick: '王思远', bio: '成都 → 北京 → 香港',
    schools: [
      { names: ['成都七中', '成都市第七中学', 'Chengdu No. 7 High School'], year: 2014, start: 2011, end: 2014 },
      { names: ['北京大学', 'Peking University'], year: 2018, start: 2014, end: 2018 },
      { names: ['香港大学', 'University of Hong Kong'], year: 2020, start: 2018, end: 2020 },
    ],
    stories: [
      { si: 0, title: '银杏大道的广播操', year: '2013', content: '成都七中林荫校区的银杏黄了的时候，广播操音乐一响，金黄的叶子簌簌往下掉。毕业十年，每到秋天还是会想起那条路。' },
      { si: 1, title: '未名湖滑冰考试周', year: '2016', content: '期末考完的那天下午，整个宿舍去未名湖滑冰。北方同学教我刹车，我摔了七次，笑到肚子疼。' },
      { si: 2, title: '太平山的夜', year: '2019', content: '在港大交换的第一学期，和朋友爬太平山看维港的灯。那一刻突然觉得，从成都到北京到香港，我的地图在一点点长大。' },
    ],
  },
  {
    nick: 'Priya Sharma', bio: 'IIT Bombay → peace ✌️',
    schools: [
      { names: ['Indian Institute of Technology Bombay'], year: 2016, start: 2012, end: 2016 },
    ],
    stories: [
      { si: 0, title: 'Mood Indigo nights', year: '2014', content: 'Mood Indigo, our college festival. I sang with the band on the main stage — terrifying, electric, unforgettable. Powai lake sparkled behind us.' },
    ],
  },
  {
    nick: 'Amara Okafor', bio: 'Lagos → Cape Town',
    schools: [
      { names: ['University of Lagos'], year: 2015, start: 2011, end: 2015 },
      { names: ['University of Cape Town'], year: 2018, start: 2016, end: 2018 },
    ],
    stories: [
      { si: 1, title: 'Table Mountain mornings', year: '2017', content: 'Studying with Table Mountain in view never gets old. On weekends we hiked Lion\'s Head at sunrise — the whole city pink and gold beneath us.' },
    ],
  },
  {
    nick: 'Diego Fernández', bio: 'Colegio Nacional → UBA',
    schools: [
      { names: ['Colegio Nacional de Buenos Aires'], year: 2013, start: 2008, end: 2013 },
      { names: ['University of Buenos Aires', 'Universidad de Buenos Aires'], year: 2019, start: 2014, end: 2019 },
    ],
    stories: [
      { si: 0, title: 'El patio del Colegio', year: '2012', content: 'Ciento cincuenta años de historia en esos pasillos. Aprendí filosofía en el mismo aula donde la estudiaron generaciones enteras de argentinos.' },
    ],
  },
  {
    nick: 'Soo-jin Park', bio: '서울 → Boston',
    schools: [
      { names: ['Seoul National University'], year: 2017, start: 2013, end: 2017 },
      { names: ['Harvard University'], year: 2021, start: 2018, end: 2021 },
    ],
    stories: [
      { si: 0, title: '관악산 첫눈', year: '2014', content: '캠퍼스 뒤 관악산에 첫눈이 오면 도서관이 다 비워졌다. 다 같이 눈사람을 만들고 라면을 끓여 먹었다. 그때가 제일 추웠고 제장 따뜻했다.' },
    ],
  },
  {
    nick: '李文博', bio: '华附 → 中大 → 墨尔本',
    schools: [
      { names: ['华南师范大学附属中学', '华师附中'], year: 2013, start: 2010, end: 2013 },
      { names: ['中山大学', 'Sun Yat-sen University'], year: 2017, start: 2013, end: 2017 },
      { names: ['University of Melbourne'], year: 2019, start: 2017, end: 2019 },
    ],
    stories: [
      { si: 1, title: '康乐园的猫', year: '2015', content: '中大康乐园的猫比学生还淡定。图书馆门口那只橘猫，陪了我四年考研的每一个傍晚。' },
    ],
  },
  {
    nick: 'Ivan Petrov', bio: 'MSU → ETH',
    schools: [
      { names: ['Moscow State University', 'Lomonosov Moscow State University'], year: 2018, start: 2014, end: 2018 },
      { names: ['ETH Zurich', 'ETH Zürich', 'Eidgenössische Technische Hochschule Zürich'], year: 2021, start: 2019, end: 2021 },
    ],
    stories: [
      { si: 0, title: 'Главное здание в тумане', year: '2016', content: 'Главное здание МГУ в тумане выглядит как замок из другого века. Сaviar на бутерброды, конспекты по матанализу — и infinite вера в себя.' },
    ],
  },
  {
    nick: 'Fatima Al-Rashid', bio: 'Al Ain → Cambridge',
    schools: [
      { names: ['United Arab Emirates University'], year: 2017, start: 2013, end: 2017 },
      { names: ['University of Cambridge'], year: 2020, start: 2017, end: 2020 },
    ],
    stories: [
      { si: 1, title: 'Punting on the Cam', year: '2018', content: 'My first time punting, I fell into the river in front of King\'s College Chapel. The tourists applauded. Cambridge teaches you humility in the funniest ways.' },
    ],
  },
  {
    nick: '山田花子', bio: 'お茶大 → ソルボンヌ',
    schools: [
      { names: ['お茶の水女子大学', 'Ochanomizu University'], year: 2018, start: 2014, end: 2018 },
      { names: ['Sorbonne University', 'Sorbonne Université'], year: 2020, start: 2018, end: 2020 },
    ],
    stories: [
      { si: 0, title: '御茶ノ水の桜', year: '2016', content: 'キャンパスの近くの神田川沿いの桜が満開になると、みんなで並んで写真を撮った。お茶大の静かな四年間だった。' },
    ],
  },
  {
    nick: 'Nguyễn Minh', bio: 'Hanoi → somewhere',
    schools: [
      { names: ['Vietnam National University, Hanoi'], year: 2019, start: 2015, end: 2019 },
    ],
    stories: [
      { si: 0, title: 'Cây phượng vĩ', year: '2018', content: 'Hoa phượng đỏ rực mỗi độ hè về. Những chiều ôn thi trong thư viện, nghe tiếng ve ngoài cửa sổ, tự nhiên thấy thương mình lại thương bạn.' },
    ],
  },
  { nick: '赵启航', schools: [{ names: ['复旦大学', 'Fudan University'], year: 2020, start: 2016, end: 2020 }], stories: [
    { si: 0, title: '光华楼的十五楼', year: '2018', content: '在光华楼自习到闭楼，出来时梧桐区的路灯全亮了。那一刻突然明白什么叫「充实」——累，但心里有光。' }] },
  { nick: '林晚风', schools: [{ names: ['浙江大学', 'Zhejiang University'], year: 2019, start: 2015, end: 2019 }], stories: [
    { si: 0, title: '启真湖的晚霞', year: '2017', content: '紫金港的启真湖，晚饭后总有人绕湖走。九月桂花开的时候，整条路都是甜的。' }] },
  { nick: '周子墨', schools: [{ names: ['武汉大学', 'Wuhan University'], year: 2018, start: 2014, end: 2018 }], stories: [
    { si: 0, title: '樱顶的樱花雨', year: '2016', content: '三月樱顶，人比花多。但清晨六点上去，只有樱花和老图书馆。大学四年最浪漫的一个早晨。' }] },
  { nick: '孙悦然', schools: [{ names: ['上海交通大学', 'Shanghai Jiao Tong University'], year: 2021, start: 2017, end: 2021 }], stories: [
    { si: 0, title: '思源湖的鸭子', year: '2019', content: '思源湖的鸭子会追着人跑。考完高数那天，我坐在湖边喂了它们一整个面包。' }] },
  { nick: '何知秋', schools: [{ names: ['南京大学', 'Nanjing University'], year: 2017, start: 2013, end: 2017 }], stories: [
    { si: 0, title: '南大的小百合', year: '2015', content: '鼓楼校区的爬山虎绿了一墙。在小百合 BBS 上认识的朋友，现在还会每年聚一次。' }] },
  { nick: '高翔', schools: [{ names: ['香港科技大学', 'Hong Kong University of Science and Technology'], year: 2019, start: 2015, end: 2019 }], stories: [
    { si: 0, title: '清水湾的日落', year: '2017', content: '科大的海边栈道，期末周走一圈，所有焦虑都被海风吹散了。日落是免费的，也是最贵的。' }] },
  { nick: 'Sophie Laurent', schools: [{ names: ['École Polytechnique'], year: 2018, start: 2014, end: 2018 }], stories: [
    { si: 0, title: 'Le bal de l\'X', year: '2017', content: 'L\'uniforme, le bal, la cour d\'honneur — quatre ans de discipline et de fierté. On se plaignait tout le temps, et pourtant on y retournerait demain.' }] },
  { nick: 'James O\'Connor', schools: [{ names: ['Trinity College Dublin'], year: 2016, start: 2012, end: 2016 }], stories: [
    { si: 0, title: 'The Long Room', year: '2014', content: 'Standing in the Long Room for the first time, 200,000 of the oldest books in Europe over your head. I whispered "wow" and the echo whispered back.' }] },
  { nick: 'Marta Rossi', schools: [{ names: ['University of Bologna', 'Università di Bologna'], year: 2019, start: 2015, end: 2019 }], stories: [
    { si: 0, title: 'Portico di San Luca', year: '2018', content: 'Correre sotto i 3.8 km di portici fino al Santuario di San Luca, all\'alba, prima delle lezioni. La città più antica del mondo occidentale, e noi così giovani.' }] },
  { nick: 'Ana Souza', schools: [{ names: ['University of São Paulo', 'Universidade de São Paulo'], year: 2017, start: 2013, end: 2017 }], stories: [
    { si: 0, title: 'O banho de fila da FUVEST', year: '2013', content: 'O portão da Filosofia e Letras na hora do almoço, oPastel na feirinha, o cinzas da Cidade Universitária. USP é caos e amor ao mesmo tempo.' }] },
  { nick: 'Carlos Mendoza', schools: [{ names: ['National Autonomous University of Mexico', 'Universidad Nacional Autónoma de México'], year: 2018, start: 2014, end: 2018 }], stories: [
    { si: 0, title: 'Los murales de la Facultad de Medicina', year: '2016', content: 'Caminar por Ciudad Universitaria es caminar dentro de un mural de Rivera. Los volcanes nos miran estudiar desde la ventanade cualquier aula.' }] },
  { nick: 'Grace Wong', schools: [{ names: ['National University of Singapore'], year: 2020, start: 2016, end: 2020 }], stories: [
    { si: 0, title: 'Supper at Utown', year: '2018', content: 'Maggi goreng at 1am in Utown, arguing about whether durian belongs on pizza. Singapore taught me that supper is a love language.' }] },
  { nick: 'Ahmed Hassan', schools: [{ names: ['Cairo University', 'جامعة القاهرة'], year: 2016, start: 2012, end: 2016 }], stories: [
    { si: 0, title: 'The clock tower', year: '2014', content: 'Everyone meets "under the clock tower" — bastabet el-sa\'a. Four years of friendships that started with that one phrase. Cairo University is chaos with a beautiful heart.' }] },
  { nick: 'Olga Kowalska', schools: [{ names: ['University of Warsaw', 'Uniwersytet Warszawski'], year: 2019, start: 2015, end: 2019 }], stories: [
    { si: 0, title: 'Kampus na Powązkach', year: '2017', content: 'Zajęcia o 8 rano, mgła nad kampuszem, termos z kawą i najlepsze rozmowy o życiu po wykładach z filozofii. Młodość pachniała wtedy kawą z automatu.' }] },
  { nick: 'Kim Min-ho', schools: [{ names: ['Yonsei University', '연세대학교'], year: 2018, start: 2014, end: 2018 }], stories: [
    { si: 0, title: 'AKARAKA', year: '2016', content: '연세인의 봄, 아카라카. 신촌이 통째로 파란색 물결이 되는 날. 목이 쉬도록 외쳤던 그날이 아직도 그립다.' }] },
  { nick: 'David Kim', schools: [{ names: ['University of Toronto'], year: 2021, start: 2017, end: 2021 }], stories: [
    { si: 0, title: 'First snow at Hart House', year: '2017', content: 'First Toronto snow, November. The whole quad went silent. Then someone threw the first snowball and it was beautiful chaos for ten minutes.' }] },
  { nick: 'Isabella Novak', schools: [{ names: ['University of Vienna', 'Universität Wien'], year: 2015, start: 2011, end: 2015 }], stories: [
    { si: 0, title: 'Der Haupthof', year: '2013', content: 'Der Haupthof der Uni Wien — tausend Jahre Geschichte, und wir saßen dort mit Billig-Kaffee und großen Plänen. Wien formt Träumer.' }] },
  { nick: '张若谷', schools: [{ names: ['中国科学技术大学', 'University of Science and Technology of China'], year: 2016, start: 2012, end: 2016 }], stories: [
    { si: 0, title: '也西湖的星空', year: '2014', content: '科大也西湖边，物理系的同学搬来望远镜看木星。那一刻我明白了，为什么这所学校的人都那么轴——宇宙太迷人了。' }] },
  { nick: 'Aisha Bello', schools: [{ names: ['University of Ghana'], year: 2018, start: 2014, end: 2018 }], stories: [
    { si: 0, title: 'Night market economics', year: '2016', content: 'Balancing macroeconomics with waakye from the night market. Legon taught me theory by day and life by night. I wouldn\'t trade it for anything.' }] },
  { nick: 'Raj Patel', schools: [{ names: ['University of Melbourne'], year: 2020, start: 2016, end: 2020 }], stories: [
    { si: 0, title: 'South Lawn in spring', year: '2018', content: 'Exams ending, South Lawn filling with picnic blankets, the clock tower striking five. Melbourne\'s spring made every all-nighter worth it.' }] },
  { nick: '刘星河', schools: [{ names: ['西安交通大学', 'Xi\'an Jiaotong University'], year: 2015, start: 2011, end: 2015 }], stories: [
    { si: 0, title: '樱花东路的春天', year: '2013', content: '兴庆校区的樱花东路，四月初开成一条粉色的河。骑车主干道上，风里全是花瓣。' }] },
  { nick: 'Elena Petrova', schools: [{ names: ['Charles University', 'Univerzita Karlova'], year: 2017, start: 2013, end: 2017 }], stories: [
    { si: 0, title: 'Kampus v centru města', year: '2015', content: 'Prednášky v budovách starých stovky let, pak pivo v klubu.skřítek. Praha je jedno velké univerzitní město — a my jsme byli jeho srdce.' }] },
  { nick: '吴语冰', schools: [{ names: ['厦门大学', 'Xiamen University'], year: 2021, start: 2017, end: 2021 }], stories: [
    { si: 0, title: '芙蓉隧道涂鸦', year: '2019', content: '芙蓉隧道里一千多幅涂鸦，每一届都会留下自己的。毕业前我也画了一幅很小的，在角落里，是一只鲸鱼。' }] },
  { nick: 'Tom Becker', schools: [{ names: ['Technical University of Berlin', 'Technische Universität Berlin'], year: 2019, start: 2015, end: 2019 }], stories: [
    { si: 0, title: 'Rooftop of the TU tower', year: '2018', content: 'The TU tower rooftop, sunset over West Berlin, Döner in hand. Engineering school is 10% formulas, 90% believing you\'ll understand them eventually.' }] },
  { nick: 'Sarah Cohen', schools: [{ names: ['Hebrew University of Jerusalem'], year: 2018, start: 2014, end: 2018 }], stories: [
    { si: 0, title: 'Sunset over the Mount of Olives', year: '2016', content: 'Studying on Mount Scopus, watching the sun set gold over the Old City every evening. Some campuses have a view; ours had three thousand years of history.' }] },
  { nick: '陈默', schools: [{ names: ['哈尔滨工业大学', 'Harbin Institute of Technology'], year: 2014, start: 2010, end: 2014 }], stories: [
    { si: 0, title: '零下三十度的早八', year: '2012', content: '哈尔滨零下三十度，从宿舍走到主楼，睫毛结霜。但工大人从不迟到——这是刻在骨子里的骄傲。' }] },
  { nick: 'Maya Lindqvist', schools: [{ names: ['Uppsala University', 'Uppsala universitet'], year: 2016, start: 2012, end: 2016 }], stories: [
    { si: 0, title: 'Valborg', year: '2014', content: 'Valborg in the student nations, champagne breakfast, floating the Fyris river in homemade boats. Uppsala celebrates spring harder than anywhere on earth.' }] },
  { nick: 'Pedro Alves', schools: [{ names: ['University of Porto', 'Universidade do Porto'], year: 2017, start: 2013, end: 2017 }], stories: [
    { si: 0, title: 'Queima das Fitas', year: '2015', content: 'A Queima das Fitas, a fita no pulso, o estádio cheio. Cinco anos (ok, cinco e meio) que valeram uma vida inteira.' }] },
];

let created = 0, skipped = 0, missed = [];
const findUser = db.prepare('SELECT id FROM users WHERE nickname = ?');
const insUser = db.prepare('INSERT INTO users (nickname, password_hash, bio) VALUES (?, ?, ?)');
const insEnroll = db.prepare('INSERT OR IGNORE INTO enrollments (user_id, school_qid, class_year, role, start_year, end_year) VALUES (?, ?, ?, ?, ?, ?)');
const insStory = db.prepare('INSERT INTO stories (user_id, school_qid, title, content, year_tag) VALUES (?, ?, ?, ?, ?)');
const bump = db.prepare('UPDATE schools SET lit_count = lit_count + 1 WHERE qid = ?');

// 单个用户的写入包成事务：任一步失败整体回滚，不留半截用户/脏 lit_count
const seedUserTx = db.transaction((u, okSchools) => {
  const { lastInsertRowid } = insUser.run(u.nick, PW, u.bio || '');
  const uid = Number(lastInsertRowid);
  for (const s of okSchools) {
    insEnroll.run(uid, s.qid, s.year ?? null, 'student', s.start ?? null, s.end ?? null);
    bump.run(s.qid);
  }
  for (const st of u.stories || []) {
    const school = okSchools[st.si] ?? okSchools[0];
    if (school) insStory.run(uid, school.qid, st.title, st.content, st.year || '');
  }
});

for (const u of USERS) {
  if (findUser.get(u.nick)) { skipped++; continue; }
  const resolved = u.schools.map((s) => ({ ...s, qid: resolveSchool(s.names) }));
  const missing = resolved.filter((s) => !s.qid);
  if (missing.length) missed.push(`${u.nick}: ${missing.map((m) => m.names[0]).join('/')}`);
  const okSchools = resolved.filter((s) => s.qid);
  if (!okSchools.length) continue;
  seedUserTx(u, okSchools);
  created++;
}

console.log(`种子用户: 新建 ${created}，跳过 ${skipped}`);
console.log(`演示密码: ${process.env.SEED_PASSWORD ? 'SEED_PASSWORD 环境变量指定' : '默认 campus2026（生产环境请设置 SEED_PASSWORD）'}`);
if (missed.length) console.log('未匹配到的学校（跳过其经历）:\n  ' + missed.join('\n  '));

// ---------- 留言墙（幂等：按 user_id + school_qid + content 判重后再插入） ----------
const findUserId = (nick) => db.prepare('SELECT id FROM users WHERE nickname = ?').get(nick)?.id;
const findSchoolQid = (candidates) => resolveSchool(candidates);
const WALL = [
  ['陈晓禾', ['清华大学', 'Tsinghua University'], '紫荆食堂三楼的糖醋里脊，毕业多年还是会想。'],
  ['王思远', ['北京大学', 'Peking University'], '农园二楼的麻辣香锅yyds，学五的小炒也想念。'],
  ['Emma Carter', ['Harvard University'], 'Widener Library at midnight — if you know, you know.'],
  ['田中悠介', ['東京大学', 'University of Tokyo'], '駒場の銀杏並木、秋は最高でした。また行きます。'],
  ['林晚风', ['浙江大学', 'Zhejiang University'], '求是鹰永远盘旋在启真湖上。'],
  ['Soo-jin Park', ['Seoul National University'], '관악산 등산 같이 갈 사람? 매주 토요일 새벽 6시, 301동 앞에서.'],
  ['Lucas Meyer', ['Technical University of Munich', 'Technische Universität München'], 'Garching 的冬天，U6 末班车，和一台没调通的机器人。'],
];
const insWall = db.prepare('INSERT INTO wall_messages (school_qid, user_id, content) VALUES (?, ?, ?)');
const wallExists = db.prepare('SELECT 1 FROM wall_messages WHERE user_id = ? AND school_qid = ? AND content = ?');
let walls = 0;
for (const [nick, names, content] of WALL) {
  const uid = findUserId(nick);
  const qid = findSchoolQid(names);
  if (uid && qid && !wallExists.get(uid, qid, content)) { insWall.run(qid, uid, content); walls++; }
}
console.log(`留言墙: 新增 ${walls} 条`);

// ---------- 时间胶囊（首次整体写入，已有数据则跳过） ----------
const capsuleCount = db.prepare('SELECT COUNT(*) c FROM time_capsules').get().c;
if (capsuleCount === 0) {
  const CAPSULES = [
    ['陈晓禾', ['清华大学', 'Tsinghua University'], '写给 2031 年的清华学弟学妹', '你们好呀，2026 年的秋天，北京刚下过第一场雨。希望你们那年的紫荆花开得也很好，希望你们也曾在某个晚自习后抬头看过星星。——2016 届学姐', '2031-09-01'],
    ['Emma Carter', ['Harvard University'], 'To the Class of 2030', 'Whatever you are freaking out about right now — it will be fine. Go touch grass along the Charles. — a 2019 grad', '2030-06-01'],
    ['王思远', ['香港大学', 'University of Hong Kong'], '十年之约', '2019 年在港大写下的：愿十年后的我，仍然会为太平山的夜景心动。', '2029-06-30'],
    ['孙悦然', ['上海交通大学', 'Shanghai Jiao Tong University'], '致思源湖的鸭子', '不知道鸭子能活多少年。如果 2033 年你们还在，替我向它们问好。', '2033-01-01'],
  ];
  const insCap = db.prepare('INSERT INTO time_capsules (user_id, school_qid, title, content, open_at) VALUES (?, ?, ?, ?, ?)');
  let caps = 0;
  for (const [nick, names, title, content, openAt] of CAPSULES) {
    const uid = findUserId(nick);
    const qid = findSchoolQid(names);
    if (uid && qid) { insCap.run(uid, qid, title, content, openAt); caps++; }
  }
  console.log(`时间胶囊: ${caps} 颗`);
} else {
  console.log(`时间胶囊已有 ${capsuleCount} 颗，跳过`);
}
const stats = db.prepare('SELECT (SELECT COUNT(*) FROM users) u, (SELECT COUNT(*) FROM enrollments) e, (SELECT COUNT(*) FROM stories) s, (SELECT COUNT(*) FROM schools WHERE lit_count>0) lit').get();
console.log('当前总量:', stats);
