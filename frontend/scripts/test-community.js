'use strict'
// Тест API раздела «Сообщество» (регистрация, права, лимиты, модерация, чат, защита запросов, закрытые разделы сайта).
// Не использует реальные секреты и данные: нужен ОТДЕЛЬНЫЙ dev-сервер с тестовым JWT_SECRET и пустой папкой данных.
//
//   1) терминал 1:  JWT_SECRET=test-secret COMMUNITY_DATA_DIR=./.data-test npm run dev        (порт 3067)
//   2) терминал 2:  TEST_JWT_SECRET=test-secret COMMUNITY_DATA_DIR=./.data-test node scripts/test-community.js [--slow]
//
// Папка данных должна быть ПУСТОЙ (тест регистрирует участников с фиксированными именами). --slow добавляет проверку перехода
// «новичок → обычный участник» (около минуты ожидания пауз). Для проверки middleware /dashboard нужен запущенный сайт.
// Переменные: BASE (по умолчанию http://localhost:3067), TEST_JWT_SECRET, COMMUNITY_DATA_DIR.
const fs = require('fs'), path = require('path'), crypto = require('crypto')
const BASE = process.env.BASE || 'http://localhost:3067'
const SECRET = process.env.TEST_JWT_SECRET
const DATA_DIR = process.env.COMMUNITY_DATA_DIR
if (!SECRET || !DATA_DIR) { console.error('Нужны TEST_JWT_SECRET и COMMUNITY_DATA_DIR (см. шапку файла).'); process.exit(2) }
const SLOW = process.argv.includes('--slow')   // с ожиданием: переход новичка (3 сообщения) → ссылки разрешены

let pass = 0, fail = 0
const failures = []
function t(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅', name) }
  else { fail++; failures.push(name); console.log('  ❌', name, detail !== undefined ? '→ ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 220) : '') }
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const b64u = x => Buffer.from(x).toString('base64url')
function mintOwnerToken() {
  const now = Math.floor(Date.now() / 1000)
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64u(JSON.stringify({ role: 'admin', type: 'access', sub: '1', iat: now, exp: now + 3600 }))
  const sig = crypto.createHmac('sha256', SECRET).update(head + '.' + body).digest('base64url')
  return `${head}.${body}.${sig}`
}

class Client {
  constructor(ip) { this.cookies = {}; this.ip = ip }
  async req(method, path, body, opt = {}) {
    const headers = { 'x-forwarded-for': this.ip || '10.9.9.9' }
    if (body !== undefined) headers['content-type'] = opt.contentType || 'application/json'
    if (opt.origin) headers['origin'] = opt.origin
    const ck = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ')
    if (ck) headers['cookie'] = ck
    const res = await fetch(BASE + path, {
      method, headers, redirect: 'manual',
      body: body === undefined ? undefined : (opt.raw ? body : JSON.stringify(body)),
    })
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pair] = sc.split(';'); const i = pair.indexOf('=')
      const name = pair.slice(0, i), val = pair.slice(i + 1)
      if (val === '' || /max-age=0/i.test(sc)) delete this.cookies[name]; else this.cookies[name] = val
    }
    let data = null
    try { data = await res.json() } catch { /* не JSON */ }
    return { status: res.status, data, headers: res.headers }
  }
  get(p, o) { return this.req('GET', p, undefined, o) }
  post(p, b, o) { return this.req('POST', p, b ?? {}, o) }
  patch(p, b, o) { return this.req('PATCH', p, b ?? {}, o) }
  del(p, o) { return this.req('DELETE', p, undefined, o) }
}

const PW = 'Tst-' + crypto.randomBytes(6).toString('hex')   // тестовый пароль (одноразовый, не печатается)

async function main() {
  const guest = new Client('10.0.1.1')
  const A = new Client('10.0.1.2'), B = new Client('10.0.1.3'), C = new Client('10.0.1.4'), D = new Client('10.0.1.5')
  const owner = new Client('10.0.1.6'); owner.cookies['access_token'] = mintOwnerToken()
  const names = { A: 'Алексей_77', B: 'Boris.Test', C: 'Cecil-C', D: 'Дмитрий_Mod' }

  // ждём, пока dev-сервер поднимется и скомпилирует маршрут (до ~3 минут)
  for (let i = 0; i < 90; i++) {
    try { const x = await fetch(BASE + '/api/community/channels'); if (x.status === 200) break } catch { /* ещё не слушает */ }
    await sleep(2000)
  }

  console.log('\n── A. Публичное чтение')
  let r = await guest.get('/api/community/channels')
  t('каналы: 200 и 16 штук (9 общих и автомобильных + 4 канала электроники + 3 канала питомцев)', r.status === 200 && r.data?.channels?.length === 16, r.status + ' ' + r.data?.channels?.length)
  const chat = r.data?.channels?.find(c => c.kind === 'chat')
  t('есть чат с id потока', !!chat?.streamThreadId, chat)
  r = await guest.get('/api/community/session')
  t('гость: viewer null, регистрация открыта', r.status === 200 && r.data?.viewer === null && r.data?.registrationOpen === true, r.data)
  r = await guest.get('/api/community/threads?channel=general')
  t('пустой канал: 0 тем', r.status === 200 && r.data?.total === 0, r.data)

  console.log('\n── B. Регистрация (валидация и защита)')
  const reg = (c, body) => c.post('/api/community/session', { mode: 'register', password: PW, accept: true, ...body })
  r = await reg(guest, { name: names.A, accept: false })
  t('без согласия с правилами → 400', r.status === 400, r.data)
  for (const bad of ['ab', 'с пробелом', '_начало', '12345', 'a'.repeat(21)]) {
    r = await reg(guest, { name: bad })
    t(`некорректное имя «${bad.slice(0, 12)}» → 400`, r.status === 400, r.data)
  }
  for (const resv of ['Admin', 'Аdmin', 'ad_min', 'Модератор', 'AutoEvoFlow', 'autoevo_flow']) {
    r = await reg(guest, { name: resv })
    t(`зарезервированное имя «${resv}» → 400`, r.status === 400, r.data)
  }
  r = await reg(guest, { name: 'Normal.User', password: '12345678' })
  t('слабый пароль → 400', r.status === 400, r.data)
  r = await reg(guest, { name: 'Normal.User', password: 'Normal.User' })
  t('пароль = имени → 400', r.status === 400, r.data)
  r = await reg(guest, { name: 'Bot.Spam', website: 'http://spam.example' })
  t('заполненная ловушка (honeypot) → 400', r.status === 400, r.data)
  r = await reg(A, { name: names.A })
  t('регистрация A → 201 и cookie', r.status === 201 && !!A.cookies['community_token'], r.data)
  t('ответ не содержит хэша/пароля', !JSON.stringify(r.data).includes(PW) && !/passHash|scrypt/i.test(JSON.stringify(r.data)))
  r = await A.get('/api/community/session')
  t('сессия A: имя, роль user, новичок', r.data?.viewer?.name === names.A && r.data.viewer.role === 'user' && r.data.viewer.isNewbie === true, r.data)
  r = await reg(guest, { name: names.A.toLowerCase() })
  t('то же имя в другом регистре → 409', r.status === 409, r.data)
  r = await reg(guest, { name: 'Алeксей_77' })   // латинская «e» вместо русской
  t('имя-двойник (латинская e) → 409', r.status === 409, r.data)
  r = await reg(B, { name: names.B }); t('регистрация B → 201', r.status === 201, r.data)
  r = await reg(C, { name: names.C }); t('регистрация C → 201', r.status === 201, r.data)
  r = await reg(D, { name: names.D }); t('регистрация D → 201', r.status === 201, r.data)
  const rl = new Client('10.0.7.7'); const codes = []
  for (let i = 1; i <= 4; i++) codes.push((await reg(rl, { name: 'Rl.User' + i })).status)
  t('4-я регистрация с одного адреса за час → 429', codes.join() === '201,201,201,429', codes.join())

  console.log('\n── C. Вход')
  const A2 = new Client('10.0.1.2')
  r = await A2.post('/api/community/session', { mode: 'login', name: names.A, password: PW + 'x' })
  const wrongPw = r
  t('неверный пароль → 401', r.status === 401, r.data)
  r = await A2.post('/api/community/session', { mode: 'login', name: 'Нет.Такого', password: PW })
  t('несуществующий пользователь → тот же 401 и тот же текст', r.status === 401 && r.data?.error === wrongPw.data?.error, r.data)
  r = await A2.post('/api/community/session', { mode: 'login', name: names.A, password: PW })
  t('верный вход → 200 и cookie', r.status === 200 && !!A2.cookies['community_token'], r.data)
  const T = new Client('10.0.8.8'); const lc = []
  for (let i = 0; i < 9; i++) lc.push((await T.post('/api/community/session', { mode: 'login', name: names.A, password: 'bad' + i })).status)
  t('перебор пароля: 9-я попытка за 15 минут → 429', lc[7] === 401 && lc[8] === 429, lc.join())
  r = await A2.del('/api/community/session')
  t('выход очищает cookie', r.status === 200 && !A2.cookies['community_token'], r.data)

  console.log('\n── D. Темы')
  r = await guest.post('/api/community/threads', { channel: 'general', title: 'Гость пишет', body: 'Текст темы от гостя без входа' })
  t('гость не может создать тему → 401', r.status === 401, r.data)
  r = await A.post('/api/community/threads', { channel: 'general', title: 'Ссылка от новичка', body: 'Смотрите https://example.com/spam тут' })
  t('новичок со ссылкой → 400', r.status === 400 && /Ссылки/.test(r.data?.error || ''), r.data)
  r = await A.post('/api/community/threads', { channel: 'general', title: 'Ко', body: 'Достаточно длинный текст темы' })
  t('короткий заголовок → 400', r.status === 400, r.data)
  r = await A.post('/api/community/threads', { channel: 'general', title: 'Нормальный заголовок', body: 'коротко' })
  t('короткий текст → 400', r.status === 400, r.data)
  r = await A.post('/api/community/threads', { channel: 'nope', title: 'Нормальный заголовок', body: 'Достаточно длинный текст' })
  t('несуществующий канал → 404', r.status === 404, r.data)
  r = await A.post('/api/community/threads', { channel: 'chat', title: 'Тема в чате', body: 'Достаточно длинный текст' })
  t('тема в чате → 400', r.status === 400, r.data)
  r = await A.post('/api/community/threads', { channel: 'general', title: 'Поколения Porsche 911: что поменялось', body: 'Давайте обсудим, как менялся 911 от 964 до 992. Что считаете переломным?', modelSlug: 'porsche-911' })
  t('тема создана → 201', r.status === 201 && r.data?.thread?.id > 0, r.data)
  const th = r.data?.thread
  t('modelSlug сохранён, автор — A', th?.modelSlug === 'porsche-911' && th?.authorName === names.A, th)
  r = await A.post('/api/community/threads', { channel: 'general', title: 'Вторая тема подряд', body: 'Ещё одна тема сразу же после первой' })
  t('вторая тема новичка сразу → 429 (пауза)', r.status === 429 && r.data?.retryAfter > 0, r.data)
  r = await guest.get('/api/community/threads?channel=general')
  t('тема видна в списке канала', r.data?.total === 1 && r.data.threads[0].id === th.id && r.data.threads[0].excerpt.includes('Давайте'), r.data)
  r = await guest.get('/api/community/threads?channel=general&q=porsche')
  t('поиск по заголовку находит тему', r.data?.total === 1, r.data?.total)
  r = await guest.get('/api/community/threads?channel=general&q=несуществующее')
  t('поиск: нет совпадений → 0', r.data?.total === 0, r.data?.total)
  r = await guest.get('/api/community/threads?channel=all&model=porsche-911')
  t('фильтр по модели (все каналы)', r.data?.total === 1, r.data?.total)
  r = await guest.get('/api/community/threads?channel=all&recent=1&limit=5')
  t('недавние обсуждения', r.data?.threads?.length === 1, r.data)

  console.log('\n── E. Ответы, лайки, правка, удаление')
  const XSS = '<script>alert(1)</script><img src=x onerror=alert(1)> **текст**'
  r = await B.post(`/api/community/threads/${th.id}/posts`, { body: XSS })
  t('ответ B → 201', r.status === 201, r.data)
  const pB = r.data?.post
  t('HTML хранится как обычный текст (экранирует интерфейс)', pB?.body === XSS, pB?.body)
  r = await B.post(`/api/community/threads/${th.id}/posts`, { body: XSS })
  t('тот же текст повторно → 409 (дубликат)', r.status === 409, r.data)
  r = await B.post(`/api/community/threads/${th.id}/posts`, { body: 'Другой текст ответа' })
  t('второй ответ новичка сразу → 429', r.status === 429, r.data)
  r = await guest.get(`/api/community/threads/${th.id}`)
  t('тема: 2 сообщения, 1 ответ, первое — открывающее', r.data?.total === 2 && r.data.thread.replyCount === 1 && r.data.posts[0].isOpening === true && r.data.posts[1].isOpening === false, r.data?.thread)
  t('гость: нельзя отвечать, есть причина', r.data?.perms?.canReply === false && !!r.data.perms.blockedReason, r.data?.perms)
  r = await A.post(`/api/community/posts/${pB.id}/like`)
  t('лайк A на сообщение B', r.status === 200 && r.data?.liked === true && r.data.likeCount === 1, r.data)
  r = await A.post(`/api/community/posts/${pB.id}/like`)
  t('повторный лайк снимает', r.data?.liked === false && r.data.likeCount === 0, r.data)
  r = await B.post(`/api/community/posts/${pB.id}/like`)
  t('лайк своего сообщения → 400', r.status === 400, r.data)
  r = await guest.post(`/api/community/posts/${pB.id}/like`)
  t('лайк гостя → 401', r.status === 401, r.data)
  r = await B.patch(`/api/community/posts/${pB.id}`, { body: 'Исправленный текст ответа' })
  t('B правит своё сообщение → 200, editedAt', r.status === 200 && !!r.data?.post?.editedAt && r.data.post.body === 'Исправленный текст ответа', r.data)
  r = await A.patch(`/api/community/posts/${pB.id}`, { body: 'Чужое правится' })
  t('A правит чужое → 403', r.status === 403, r.data)
  r = await B.patch(`/api/community/posts/${pB.id}`, { body: 'Теперь тут ссылка https://example.com' })
  t('новичок добавляет ссылку правкой → 400', r.status === 400, r.data)
  r = await A.del(`/api/community/posts/${pB.id}`)
  t('A удаляет чужое → 403', r.status === 403, r.data)
  r = await A.del(`/api/community/threads/${th.id}`)
  t('автор не удаляет тему, где уже есть ответы → 403', r.status === 403, r.data)
  r = await A.del(`/api/community/posts/${th.id}`)   // id сообщения != id темы; проверяем только что не падает
  t('удаление по чужому/несуществующему id не падает (404/403)', [403, 404].includes(r.status), r.status)
  r = await B.del(`/api/community/posts/${pB.id}`)
  t('B удаляет своё → 200', r.status === 200, r.data)
  r = await guest.get(`/api/community/threads/${th.id}`)
  const delPost = r.data?.posts?.find(p => p.id === pB.id)
  t('удалённое сообщение: deleted=true, текст скрыт', delPost?.deleted === true && delPost.body === '' && delPost.deletedBy === 'author', delPost)
  t('счётчик ответов уменьшился', r.data?.thread?.replyCount === 0, r.data?.thread)

  console.log('\n── F. Жалобы и доступ к модерации')
  r = await B.post('/api/community/reports', { threadId: th.id, reason: 'Подозрение на спам' })
  t('жалоба на тему → 201', r.status === 201, r.data)
  r = await B.post('/api/community/reports', { threadId: th.id, reason: 'Ещё раз то же самое' })
  t('повторная жалоба на то же → 409', r.status === 409, r.data)
  r = await guest.post('/api/community/reports', { threadId: th.id, reason: 'Гость жалуется' })
  t('жалоба гостя → 401', r.status === 401, r.data)
  r = await A.get('/api/community/admin')
  t('обычный участник: сводка модератора → 403', r.status === 403, r.data)
  r = await guest.get('/api/community/admin')
  t('гость: сводка модератора → 401', r.status === 401, r.data)
  r = await A.post('/api/community/admin', { action: 'setRole', name: names.A, role: 'admin' })
  t('участник не может выдать себе права → 403', r.status === 403, r.data)
  r = await A.patch(`/api/community/threads/${th.id}`, { pinned: true })
  t('участник не может закрепить тему → 403', r.status === 403, r.data)

  console.log('\n── G. Владелец (администратор) и модератор')
  r = await owner.get('/api/community/session')
  t('владелец распознан как admin', r.data?.viewer?.role === 'admin' && r.data.viewer.name === 'AutoEvoFlow', r.data)
  t('email владельца не раскрывается', !/@/.test(JSON.stringify(r.data)))
  r = await owner.get('/api/community/admin')
  t('сводка: 1 жалоба, 4+ участника', r.status === 200 && r.data?.reports?.length === 1 && r.data.stats.users >= 4, r.data?.stats)
  const repId = r.data?.reports?.[0]?.id
  r = await owner.patch(`/api/community/threads/${th.id}`, { pinned: true, locked: true })
  t('закрепить и закрыть тему', r.status === 200 && r.data?.thread?.pinned && r.data.thread.locked, r.data)
  r = await B.post(`/api/community/threads/${th.id}/posts`, { body: 'Пишу в закрытую тему' })
  t('участник в закрытой теме → 403', r.status === 403, r.data)
  r = await owner.post(`/api/community/threads/${th.id}/posts`, { body: 'Модератор отвечает в закрытой теме' })
  t('владелец отвечает в закрытой теме → 201', r.status === 201, r.data)
  r = await owner.patch(`/api/community/threads/${th.id}`, { locked: false, title: 'Поколения Porsche 911 (закреплено)', channel: 'evolution' })
  t('открыть, переименовать, перенести в «evolution»', r.status === 200 && r.data.thread.channelSlug === 'evolution' && !r.data.thread.locked, r.data)
  r = await owner.post('/api/community/admin', { action: 'setRole', name: names.D, role: 'moderator' })
  t('D назначен модератором', r.status === 200, r.data)
  r = await D.get('/api/community/admin')
  t('модератор видит сводку', r.status === 200, r.data)
  r = await D.post('/api/community/admin', { action: 'setRole', name: names.B, role: 'moderator' })
  t('модератор не назначает модераторов → 403', r.status === 403, r.data)
  r = await D.post('/api/community/admin', { action: 'ban', name: names.D, days: 1 })
  t('модератор не может ограничить модератора → 403', r.status === 403, r.data)
  r = await D.post('/api/community/admin', { action: 'setRegistration', open: false })
  t('модератор не закрывает регистрацию → 403', r.status === 403, r.data)
  r = await D.patch(`/api/community/threads/${th.id}`, { pinned: false })
  t('модератор снимает закрепление → 200', r.status === 200 && r.data.thread.pinned === false, r.data)
  r = await D.post('/api/community/admin', { action: 'ban', name: names.C, days: 1, reason: 'тест' })
  t('модератор ограничивает участника C', r.status === 200, r.data)
  r = await C.post('/api/community/threads', { channel: 'general', title: 'Тема от ограниченного', body: 'Пытаюсь написать под ограничением' })
  t('ограниченный не может писать → 403 с причиной', r.status === 403 && /ограничена/.test(r.data?.error || ''), r.data)
  r = await C.get('/api/community/session')
  t('сессия C показывает ограничение', !!r.data?.viewer?.banned, r.data?.viewer)
  r = await D.post('/api/community/admin', { action: 'unban', name: names.C })
  t('снятие ограничения', r.status === 200, r.data)
  r = await owner.post('/api/community/admin', { action: 'resolveReport', id: repId, resolution: 'removed' })
  t('жалоба решена удалением темы', r.status === 200, r.data)
  r = await guest.get(`/api/community/threads/${th.id}`)
  t('удалённая тема скрыта от гостей → 404', r.status === 404, r.data)
  r = await owner.get(`/api/community/threads/${th.id}`)
  t('модератор видит удалённую тему', r.status === 200 && r.data.thread.deleted === true, r.data?.thread)
  r = await owner.post('/api/community/admin', { action: 'setRegistration', open: false })
  r = await reg(new Client('10.0.5.5'), { name: 'Late.Comer' })
  t('регистрация закрыта → 403', r.status === 403, r.data)
  await owner.post('/api/community/admin', { action: 'setRegistration', open: true })
  r = await owner.post('/api/community/admin', { action: 'createChannel', slug: 'testchan', title: 'Тестовый канал', description: 'Для проверки' })
  t('создание канала', r.status === 200, r.data)
  r = await owner.post('/api/community/admin', { action: 'createChannel', slug: 'all', title: 'Зарезервировано' })
  t('зарезервированный адрес канала → 400', r.status === 400, r.data)
  r = await owner.post('/api/community/admin', { action: 'createChannel', slug: 'testchan', title: 'Дубль' })
  t('дубль адреса канала → 409', r.status === 409, r.data)
  r = await owner.post('/api/community/admin', { action: 'createChannel', slug: 'testchat', title: 'Тестовый чат', kind: 'chat' })
  t('создание чата', r.status === 200, r.data)
  r = await guest.get('/api/community/channels')
  t('каналов стало 18, у нового чата есть поток', r.data?.channels?.length === 18 && !!r.data.channels.find(c => c.slug === 'testchat')?.streamThreadId, r.data?.channels?.length)

  console.log('\n── H. Чат')
  r = await A.post(`/api/community/threads/${chat.streamThreadId}/posts`, { body: 'Привет из чата!' })
  t('сообщение в чат → 201', r.status === 201, r.data)
  const m1 = r.data?.post
  r = await A.post(`/api/community/threads/${chat.streamThreadId}/posts`, { body: 'Второе сразу' })
  t('вторая реплика в чате сразу → 429 (3 с)', r.status === 429, r.data)
  r = await B.post(`/api/community/threads/${chat.streamThreadId}/posts`, { body: 'x'.repeat(501) })
  t('сообщение >500 символов → 400', r.status === 400, r.data)
  r = await guest.get(`/api/community/threads/${chat.streamThreadId}?after=0`)
  t('опрос after=0 возвращает сообщения', r.status === 200 && r.data.posts.length === 1 && r.data.posts[0].id === m1.id, r.data?.posts?.length)
  r = await guest.get(`/api/community/threads/${chat.streamThreadId}?after=${m1.id}`)
  t('опрос after=<последний> → пусто', r.data?.posts?.length === 0, r.data?.posts?.length)
  r = await guest.get(`/api/community/threads/${chat.streamThreadId}?tail=50`)
  t('tail=50', r.data?.posts?.length === 1, r.data?.posts?.length)
  r = await guest.get('/api/community/threads?channel=chat')
  t('канал-чат: список тем пуст, но информация о канале есть', r.data?.channel?.kind === 'chat' && r.data.total === 0, r.data?.channel)
  r = await A.del(`/api/community/posts/${m1.id}`)
  t('автор удаляет своё сообщение в чате (не «удаляет тему»)', r.status === 200, r.data)
  r = await guest.get(`/api/community/threads/${chat.streamThreadId}`)
  t('поток чата не помечен удалённым', r.status === 200 && r.data.thread.deleted === false, r.data?.thread)

  console.log('\n── I. Безопасность запросов')
  r = await A.post('/api/community/reports', { threadId: 1, reason: 'проверка источника' }, { origin: 'http://evil.example' })
  t('чужой Origin → 403', r.status === 403, r.data)
  r = await A.post('/api/community/reports', { threadId: 1, reason: 'проверка источника' }, { origin: 'null' })
  t('Origin: null → 403', r.status === 403, r.data)
  r = await A.post('/api/community/reports', { threadId: 99999, reason: 'проверка источника' }, { origin: BASE })
  t('свой Origin проходит проверку (дальше 404 «нет такой темы»)', r.status === 404, r.data)
  r = await A.req('POST', '/api/community/reports', 'threadId=1&reason=abc', { contentType: 'text/plain', raw: true })
  t('не-JSON Content-Type → 415', r.status === 415, r.data)
  r = await A.req('POST', '/api/community/reports', '{"reason":"' + 'я'.repeat(50000) + '"}', { raw: true })
  t('огромное тело → 413', r.status === 413, r.status)
  r = await A.req('POST', '/api/community/reports', '[1,2,3]', { raw: true })
  t('JSON-массив вместо объекта → 400', r.status === 400, r.data)
  const forged = new Client('10.0.2.2'); forged.cookies['community_token'] = A.cookies['community_token'].slice(0, -3) + 'AAA'
  r = await forged.post('/api/community/reports', { threadId: 1, reason: 'поддельный токен' })
  t('подделанный токен → как гость (401)', r.status === 401, r.data)
  const confused = new Client('10.0.2.3'); confused.cookies['access_token'] = A.cookies['community_token']
  r = await confused.get('/api/community/admin')
  t('токен участника в роли токена владельца не даёт прав (401)', r.status === 401, r.data)
  r = await guest.get('/api/community/threads/abc'); t('/threads/abc → 404', r.status === 404, r.status)
  r = await guest.get('/api/community/threads/0'); t('/threads/0 → 404', r.status === 404, r.status)
  r = await guest.get('/api/community/threads/999999'); t('/threads/999999 → 404', r.status === 404, r.status)
  r = await guest.get('/api/community/threads/1?page=-5&after=zz&tail=-1')
  t('мусорные параметры страницы не ломают ответ', [200, 404].includes(r.status), r.status)
  r = await guest.get('/api/community/threads?channel=%27%20OR%201%3D1')
  t('странный slug канала → 404', r.status === 404, r.status)

  console.log('\n── J. Участники сообщества не получают доступ к закрытым разделам сайта')
  const mid = new Client('10.0.2.4'); mid.cookies['community_token'] = A.cookies['community_token']
  for (const p of ['/dashboard', '/compare', '/dashboard/admin']) {
    r = await mid.get(p)
    t(`${p} с cookie участника → редирект на /login`, [307, 308].includes(r.status) && /\/login/.test(r.headers.get('location') || ''), r.status + ' ' + r.headers.get('location'))
  }
  r = await confused.get('/dashboard')
  t('/dashboard с токеном участника в access_token → редирект на /login', [307, 308].includes(r.status) && /\/login/.test(r.headers.get('location') || ''), r.status + ' ' + r.headers.get('location'))
  r = await owner.get('/dashboard')
  t('/dashboard с токеном владельца открывается (контроль, что тест рабочий)', r.status === 200, r.status)
  r = await guest.get('/community')
  t('/community открывается без входа', r.status === 200, r.status)
  for (const p of ['/directories', '/account']) {
    r = await guest.get(p)
    t(`${p} открывается без входа`, r.status === 200, r.status)
  }

  console.log('\n── M. Справочники и подписки')
  const ENDPOINT = '/api/industries'
  r = await guest.get(ENDPOINT)
  const byId = id => r.data?.industries?.find(i => i.def.id === id)
  t('гость: реестр справочников отдаётся (8 справочников, viewer null)', r.status === 200 && r.data?.industries?.length === 8 && r.data.viewer === null, r.status)
  t('гость: автомобили открыты всем (public)', byId('auto')?.access.allowed === true && byId('auto').access.reason === 'public', byId('auto'))
  t('гость: электроника закрыта, пробный период без входа недоступен', byId('electronics')?.access.allowed === false && byId('electronics').access.reason === 'locked' && byId('electronics').access.trial.available === false, byId('electronics'))
  t('гость: «чипы» — скоро (не подключена)', byId('chips')?.access.reason === 'soon' && byId('chips').access.allowed === false, byId('chips'))
  t('гость: «питомцы» — пилот, открыт всем, пробный период не нужен', byId('pets')?.def.status === 'pilot' && byId('pets').access.allowed === true && byId('pets').access.reason === 'public' && byId('pets').access.trial.available === false, byId('pets'))
  r = await guest.get(`${ENDPOINT}/pets/pack`)
  const pets = r.data
  t('гость: пакет «питомцев» — полный, не превью', r.status === 200 && pets?.locked === false && pets.previewFamily === null && pets.nodes.length === pets.meta.totalCount && pets.nodes.length > 0, `${pets?.nodes?.length} узлов, locked=${pets?.locked}`)
  t('питомцы: все связи ведут к существующим узлам, хронология не нарушена', pets?.edges?.length > 0 && pets.edges.every(e => { const a = pets.nodes.find(n => n.id === e.source), b = pets.nodes.find(n => n.id === e.target); return a && b && a.year <= b.year }), `${pets?.edges?.length} связей`)
  t('питомцы: у каждой породы есть подпись года и ссылка на статью-источник', pets?.nodes?.every(n => !!n.yearLabel && !!n.wiki?.url) === true, '')
  t('питомцы: сверено с источником всё, что заявлено (verifiedCount = узлов с verified)', pets?.meta?.verifiedCount === pets?.nodes?.filter(n => n.verified).length, pets?.meta)
  r = await guest.get(`${ENDPOINT}/electronics/pack`)
  t('гость: пакет электроники — только превью (locked, одно семейство)', r.status === 200 && r.data?.locked === true && r.data.nodes.length === 20 && r.data.nodes.every(n => n.family === 'apple-iphone'), `${r.data?.nodes?.length} узлов`)
  t('гость: в превью нет рёбер к скрытым узлам', r.data?.edges?.every(e => r.data.nodes.some(n => n.id === e.source) && r.data.nodes.some(n => n.id === e.target)), '')
  t('гость: видно общее число поколений и семейства (витрина)', r.data?.meta?.totalCount === 104 && r.data.families.length === 8 && r.data.families.reduce((s, f) => s + f.nodeCount, 0) === 104, r.data?.meta)
  const hiddenNode = 'gf-40'
  t('гость: скрытое поколение в ответе отсутствует', !JSON.stringify(r.data).includes(`"${hiddenNode}"`), '')
  r = await guest.get(`${ENDPOINT}/chips/pack`); t('пакет планируемого справочника → 404', r.status === 404, r.status)
  r = await guest.get(`${ENDPOINT}/auto/pack`); t('у автомобилей пакета нет (старый граф) → 404', r.status === 404, r.status)
  r = await guest.get(`${ENDPOINT}/nope/pack`); t('неизвестный справочник → 404', r.status === 404, r.status)
  r = await guest.get(`${ENDPOINT}/..%2F..%2Fpackage/pack`); t('попытка выйти из каталога пакетов → 404', r.status === 404, r.status)
  r = await guest.post(`${ENDPOINT}/electronics/trial`); t('гость: пробный период → 401', r.status === 401, r.status)

  // участник A (уже зарегистрирован выше): пробный период
  r = await A.get(ENDPOINT)
  t('A: пробный период по электронике доступен', byId('electronics')?.access.trial.available === true && r.data.viewer?.name === names.A, byId('electronics')?.access)
  r = await A.post(`${ENDPOINT}/chips/trial`); t('пробный период для неподключённого справочника → 400', r.status === 400, r.data)
  r = await A.post(`${ENDPOINT}/auto/trial`); t('пробный период для открытого справочника → 400', r.status === 400, r.data)
  r = await A.post(`${ENDPOINT}/pets/trial`); t('пробный период для открытого справочника-пилота («питомцы») → 400', r.status === 400, r.data)
  r = await A.post(`${ENDPOINT}/electronics/trial`, undefined, { origin: 'http://evil.example' }); t('пробный период с чужого Origin → 403', r.status === 403, r.status)
  r = await A.post(`${ENDPOINT}/electronics/trial`)
  t('A: пробный период начат (срок ≈7 дней)', r.status === 200 && Date.parse(r.data?.until) - Date.now() > 6.9 * 864e5 && Date.parse(r.data.until) - Date.now() < 7.1 * 864e5, r.data)
  r = await A.get(`${ENDPOINT}/electronics/pack`)
  t('A: полный пакет (104 узла, не locked)', r.status === 200 && r.data?.locked === false && r.data.nodes.length === 104 && r.data.edges.length === 96, `${r.data?.nodes?.length}/${r.data?.edges?.length}`)
  r = await A.get(ENDPOINT)
  t('A: причина доступа — «пробный период», есть срок', byId('electronics')?.access.reason === 'trial' && !!byId('electronics').access.until, byId('electronics')?.access)
  r = await A.post(`${ENDPOINT}/electronics/trial`); t('A: второй пробный период → 409', r.status === 409, r.data)
  r = await B.get(`${ENDPOINT}/electronics/pack`); t('B (без доступа): пакет — превью', r.data?.locked === true && r.data.nodes.length === 20, r.data?.locked)
  r = await owner.get(`${ENDPOINT}/electronics/pack`); t('владелец: полный пакет без подписки', r.data?.locked === false && r.data.nodes.length === 104, r.data?.locked)
  r = await owner.post(`${ENDPOINT}/electronics/trial`); t('владельцу пробный период не нужен → 400', r.status === 400, r.data)

  // выдача и отзыв администратором
  r = await D.post('/api/community/admin', { action: 'grantAccess', name: names.B, industry: 'electronics' }); t('модератор не выдаёт доступ → 403', r.status === 403, r.status)
  r = await owner.post('/api/community/admin', { action: 'grantAccess', name: names.B, industry: 'nope' }); t('выдача на неизвестный справочник → 404', r.status === 404, r.data)
  r = await owner.post('/api/community/admin', { action: 'grantAccess', name: names.B, industry: 'electronics', days: 'abc' }); t('срок-строка → 400 (не бессрочно!)', r.status === 400, r.data)
  r = await owner.post('/api/community/admin', { action: 'grantAccess', name: names.B, industry: 'electronics', days: -5 }); t('отрицательный срок → 400', r.status === 400, r.data)
  r = await owner.post('/api/community/admin', { action: 'grantAccess', name: names.B, industry: 'electronics', days: 0.00003 })
  t('короткая выдача B (≈2,6 с)', r.status === 200, r.data)
  r = await B.get(`${ENDPOINT}/electronics/pack`); t('B: доступ открылся', r.data?.locked === false, r.data?.locked)
  await sleep(3500)
  r = await B.get(`${ENDPOINT}/electronics/pack`); t('B: доступ закончился по сроку — снова превью', r.data?.locked === true, r.data?.locked)
  r = await B.get(ENDPOINT); t('B: пробный период всё ещё доступен (выданный доступ его не тратит)', byId('electronics')?.access.trial.available === true, byId('electronics')?.access)
  r = await owner.post('/api/community/admin', { action: 'grantAccess', name: names.C, industry: '*', days: 1 }); t('C: выдан доступ ко всем на сутки', r.status === 200, r.data)
  r = await C.get(`${ENDPOINT}/electronics/pack`); t('C: «все справочники» открывают электронику', r.data?.locked === false, r.data?.locked)
  r = await owner.post('/api/community/admin', { action: 'revokeAccess', name: names.C, industry: 'electronics' }); t('отзыв по конкретному справочнику не трогает доступ «ко всем» → 404', r.status === 404, r.data)
  r = await owner.post('/api/community/admin', { action: 'revokeAccess', name: names.C, industry: '*' }); t('C: доступ «ко всем» отозван', r.status === 200, r.data)
  r = await C.get(`${ENDPOINT}/electronics/pack`); t('C: после отзыва — снова превью', r.data?.locked === true, r.data?.locked)
  r = await owner.post('/api/community/admin', { action: 'revokeAccess', name: names.A, industry: 'electronics' }); t('отзыв пробного периода у A', r.status === 200, r.data)
  r = await A.get(`${ENDPOINT}/electronics/pack`); t('A: после отзыва — превью', r.data?.locked === true, r.data?.locked)
  r = await A.post(`${ENDPOINT}/electronics/trial`); t('A: пробный период после отзыва не возобновляется (история сохранена) → 409', r.status === 409, r.data)
  r = await owner.get('/api/community/admin'); t('в панели админа есть список подписчиков', Array.isArray(r.data?.subscribers), r.data?.subscribers)

  // каналы по справочникам
  r = await guest.get('/api/community/channels?industry=electronics')
  const slugsEl = (r.data?.channels || []).map(c => c.slug)
  t('каналы электроники: 4 своих + общие (general, site, chat) + созданные без справочника', ['el-gpu', 'el-phones', 'el-laptops', 'el-evolution', 'general', 'site', 'chat'].every(s => slugsEl.includes(s)) && !slugsEl.includes('ev') && !slugsEl.includes('classics'), slugsEl.join())
  r = await guest.get('/api/community/channels?industry=auto')
  const slugsAuto = (r.data?.channels || []).map(c => c.slug)
  t('каналы автомобилей: свои + общие, без каналов электроники', ['ev', 'classics', 'general', 'chat'].every(s => slugsAuto.includes(s)) && !slugsAuto.some(s => s.startsWith('el-')), slugsAuto.join())
  r = await guest.get('/api/community/channels')
  t('без фильтра — все каналы', (r.data?.channels || []).length === 18, (r.data?.channels || []).length)
  r = await guest.get('/api/community/channels?industry=pets')
  const slugsPets = (r.data?.channels || []).map(c => c.slug)
  t('каналы питомцев: 3 своих + общие, без каналов автомобилей и электроники', ['pets-evolution', 'pets-dogs', 'pets-cats', 'general', 'site', 'chat'].every(s => slugsPets.includes(s)) && !slugsPets.includes('ev') && !slugsPets.some(s => s.startsWith('el-')), slugsPets.join())
  t('каналы питомцев не попадают в автомобили и электронику', !slugsAuto.some(s => s.startsWith('pets-')) && !slugsEl.some(s => s.startsWith('pets-')), '')
  r = await owner.post('/api/community/admin', { action: 'createChannel', slug: 'el-test', title: 'Канал электроники', industry: 'electronics' }); t('канал со справочником создаётся', r.status === 200, r.data)
  r = await owner.post('/api/community/admin', { action: 'createChannel', slug: 'bad-ind', title: 'Плохой справочник', industry: 'nope' }); t('канал с неизвестным справочником → 400', r.status === 400, r.data)
  r = await guest.get('/api/community/channels?industry=auto'); t('новый канал электроники не виден в автомобилях', !(r.data?.channels || []).some(c => c.slug === 'el-test'), '')

  if (SLOW) {
    console.log('\n── K. Новичок → обычный участник (занимает ~1 мин)')
    const E = new Client('10.0.1.9')
    r = await reg(E, { name: 'Евгений_K' })
    t('регистрация E → 201', r.status === 201, r.data)
    let me = (await E.get('/api/community/session')).data?.viewer
    t('до: E — новичок, 0 сообщений', me?.isNewbie === true && me.postCount === 0, me)
    const th2 = (await owner.post('/api/community/threads', { channel: 'general', title: 'Тема владельца для проверок', body: 'Здесь E будет отвечать, чтобы набрать три сообщения' })).data?.thread
    for (let i = 1; i <= 3; i++) {
      r = await E.post(`/api/community/threads/${th2.id}/posts`, { body: `Ответ номер ${i} для набора сообщений` })
      t(`ответ ${i} от E`, r.status === 201, r.data)
      if (i < 3) await sleep(15500)
    }
    me = (await E.get('/api/community/session')).data?.viewer
    t('после трёх сообщений E больше не новичок', me?.isNewbie === false && me.postCount === 3, me)
    r = await E.post(`/api/community/threads/${th2.id}/posts`, { body: 'a https://a.ru b https://b.ru c https://c.ru d https://d.ru' })
    t('4 ссылки сразу → 400 (лимит 3)', r.status === 400 && /ссылок/.test(r.data?.error || ''), r.data)
    await sleep(8500)
    r = await E.post(`/api/community/threads/${th2.id}/posts`, { body: 'Теперь можно со ссылкой: https://example.com/page' })
    t('одна ссылка после трёх сообщений разрешена', r.status === 201, r.data)
  }

  console.log('\n── L. Данные на диске')
  const file = path.join(DATA_DIR, 'community.json')
  const raw = fs.readFileSync(file, 'utf8')
  const dbj = JSON.parse(raw)
  t('файл данных читается, версия 1', dbj.version === 1)
  t('пароли в открытом виде не хранятся', !raw.includes(PW), '')
  t('хэши паролей в формате «соль:хэш»', Object.values(dbj.users).every(u => /^[0-9a-f]{32}:[0-9a-f]{128}$/.test(u.passHash)))
  t('в файле нет IP-адресов тестовых клиентов', !/10\.0\.1\.|10\.9\.9\./.test(raw))
  console.log(`\nУчастников в базе: ${Object.keys(dbj.users).length}, тем: ${Object.keys(dbj.threads).length}, сообщений: ${Object.keys(dbj.posts).length}`)

  console.log(`\n════ Итог: ${pass} прошло, ${fail} упало`)
  if (fail) { console.log('Упавшие:\n - ' + failures.join('\n - ')); process.exit(1) }
}
main().catch(e => { console.error('ОШИБКА ТЕСТА:', e); process.exit(2) })
