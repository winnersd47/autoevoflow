'use strict'
/**
 * Проверка сопоставления узла графа с категорией Wikimedia Commons и отбора фотографий БЕЗ сети.
 * Запуск: node scripts/test-commons.js   (код выхода ≠ 0 при провале)
 */
const assert = require('assert/strict')
const C = require('./lib/commons')

let passed = 0
const check = (name, fn) => { try { fn(); passed++; console.log('  ✓', name) } catch (e) { console.log('  ✗', name, '\n     ', String(e.message).split('\n').slice(0, 3).join('\n      ')); process.exitCode = 1 } }

const BMW = ['bmw']
const z3c = { id: 'bmw-z3m-coupe', label: 'Z3 M Coupe', fullName: 'BMW Z3 M Coupe (E36/8)', codeName: 'E36/8', brandName: 'BMW', year: 1998 }
const m3 = { id: 'bmw-m3-e46', label: 'M3 E46', codeName: 'E46 M3', brandName: 'BMW', year: 2000 }
const c5 = { id: 'chevy-corvette-c5', label: 'Corvette C5', codeName: 'C5', brandName: 'Chevrolet', year: 1997 }

console.log('Commons: сопоставление и отбор (без сети):')

check('Z3 M Coupe (E36/8) находит свою категорию, но не Roadster (E36/7), не Z4 и не общую «Z3 M»', () => {
  assert.equal(C.matchCategory(z3c, 'Category:BMW Z3 M (E36/8)', BMW).ok, true)
  assert.equal(C.matchCategory(z3c, 'Category:BMW Z3 M (E36/7)', BMW).ok, false)
  assert.equal(C.matchCategory(z3c, 'Category:BMW Z4', BMW).ok, false)
  assert.equal(C.matchCategory(z3c, 'Category:BMW Z3 M', BMW).ok, false) // нет кода поколения — не гадаем
})

check('чужие коды отсекаются (M3 E46 ≠ M3 E36 ≠ M5 E46), годы допустимы, нужна марка', () => {
  assert.equal(C.matchCategory(m3, 'Category:BMW M3 (E46)', BMW).ok, true)
  assert.equal(C.matchCategory(m3, 'Category:BMW M3 (E36)', BMW).ok, false)
  assert.equal(C.matchCategory(m3, 'Category:BMW M5 (E46)', BMW).ok, false)
  assert.equal(C.matchCategory(m3, 'Category:BMW M3 (E46) 2004', BMW).ok, true)
  assert.equal(C.matchCategory(m3, 'Category:Alpina M3 (E46)', BMW).ok, false) // без марки BMW
})

check('лучшая категория — самая «чистая»: без лишних слов', () => {
  const best = C.bestCategory(m3, ['Category:BMW M3 (E46) interior', 'Category:BMW M3 (E46)', 'Category:BMW M3 (E36)'], BMW)
  assert.equal(best.title, 'Category:BMW M3 (E46)')
  assert.equal(C.bestCategory(c5, ['Category:Chevrolet Corvette (C6)', 'Category:Ford Mustang (C5)'], ['chevrolet']), null)
  assert.equal(C.bestCategory(c5, ['Category:Chevrolet Corvette (C5)', 'Category:Chevrolet Corvette (C6)'], ['chevrolet']).title, 'Category:Chevrolet Corvette (C5)')
})

const photo = (o = {}) => ({ title: 'File:BMW Z3 M Coupe.jpg', mime: 'image/jpeg', width: 3008, height: 1720, license: 'CC BY-SA 3.0', artist: 'Автор', ...o })
const PD = { license: 'Public domain' }
check('фото: по умолчанию только лицензии БЕЗ атрибуции (PD/CC0); CC BY/BY-SA — только с allowAttribution; формат, размер, пропорции, не интерьер', () => {
  assert.equal(C.acceptablePhoto(photo()), false) // CC BY-SA требует автора — без подписей не берём
  assert.equal(C.acceptablePhoto(photo(), { allowAttribution: true }), true)
  assert.equal(C.acceptablePhoto(photo({ license: 'CC BY 2.0' })), false)
  assert.equal(C.acceptablePhoto(photo({ license: 'Public domain' })), true)
  assert.equal(C.acceptablePhoto(photo({ license: 'CC0' })), true)
  assert.equal(C.acceptablePhoto(photo({ mime: 'image/svg+xml' })), false)
  assert.equal(C.acceptablePhoto(photo({ width: 800, height: 500 })), false)
  assert.equal(C.acceptablePhoto(photo({ width: 1200, height: 1800 })), false) // портрет
  assert.equal(C.acceptablePhoto(photo({ license: 'GFDL' }), { allowAttribution: true }), false)
  assert.equal(C.acceptablePhoto(photo({ license: 'CC BY-NC 4.0' }), { allowAttribution: true }), false)
  assert.equal(C.acceptablePhoto(photo({ license: 'Public domain', title: 'File:BMW Z3 interior.jpg' })), false)
})

check('отбор: крупные вперёд, не больше трёх от одного автора, без дублей, предел', () => {
  const files = [
    ...[1, 2, 3, 4, 5].map(i => photo({ ...PD, title: `File:A${i}.jpg`, width: 4000 - i, height: 2500, artist: 'Один' })),
    photo({ ...PD, title: 'File:B1.jpg', width: 2000, height: 1200, artist: 'Другой' }),
    photo({ ...PD, title: 'File:A1.jpg', width: 4000, height: 2500, artist: 'Один' }), // дубль по названию
    photo({ title: 'File:C1.jpg', width: 5000, height: 3000, artist: 'Третий' }), // CC BY-SA — без allowAttribution не берётся
  ]
  const out = C.pickPhotos(files, 12, 3)
  assert.deepEqual(out.map(f => f.title), ['File:A1.jpg', 'File:A2.jpg', 'File:A3.jpg', 'File:B1.jpg'])
  assert.equal(C.pickPhotos(files, 2, 3).length, 2)
})

check('запись галереи: автор и лицензия сохраняются, пустой автор → «Wikimedia Commons», ссылка на страницу файла', () => {
  const g = C.toGalleryImage({ ...photo(), thumbUrl: 'https://upload.wikimedia.org/x_1280.jpg', url: 'https://upload.wikimedia.org/x.jpg', thumbWidth: 1280, thumbHeight: 732, pageUrl: 'https://commons.wikimedia.org/wiki/File:BMW_Z3_M_Coupe.jpg', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0' }, z3c)
  assert.equal(g.credit.author, 'Автор'); assert.equal(g.credit.license, 'CC BY-SA 3.0'); assert.equal(g.gen, 'bmw-z3m-coupe')
  assert.equal(g.title, 'BMW Z3 M Coupe'); assert.equal(g.w, 1280)
  assert.equal(C.toGalleryImage({ ...photo({ artist: 'No machine-readable author provided' }), thumbUrl: 'u', url: 'u' }, z3c).credit.author, 'Wikimedia Commons')
})

check('чужая модель в названии файла отсекается (Cayman и 911 в категории Boxster), свои слова и общие слова — нет', () => {
  const mk = (id, slug, label) => ({ id, label, brandId: 'porsche', brandName: 'Porsche', modelSlug: slug })
  const nodes = [mk('b1', 'porsche-boxster', 'Boxster GTS'), mk('c1', 'porsche-cayman', 'Cayman GTS'), mk('n1', 'porsche-911-carrera', '911 Carrera'), mk('m1', 'porsche-macan', 'Macan')]
  const idx = C.buildIdentityIndex(nodes)
  const own = C.tokens('Boxster GTS')
  assert.equal(C.titleConflicts('File:Porsche ABA-982J2 718 Cayman GTS.jpg', 'porsche-boxster', 'porsche', idx, own), true)
  assert.equal(C.titleConflicts('File:Porsche GH-997M9701 911 Carrera S (22091108170).jpg', 'porsche-boxster', 'porsche', idx, own), true)
  assert.equal(C.titleConflicts('File:Porsche 981 Boxster GTS (2014).jpg', 'porsche-boxster', 'porsche', idx, own), false)
  assert.equal(C.titleConflicts('File:Statfold Barn Railway (50338087697).jpg', 'porsche-boxster', 'porsche', idx, own), false)
  assert.equal(C.titleConflicts('File:Porsche Cayman GTS.jpg', 'porsche-cayman', 'porsche', idx, C.tokens('Cayman GTS')), false) // для своей модели слово не чужое
  // числовое имя модели (911): первое трёхзначное число в имени группы; годы не считаются именами
  assert.deepEqual(C.identityWords('porsche-911-carrera', ['porsche']).sort(), ['911', 'carrera'])
  assert.equal(C.titleConflicts('File:Porsche ABA-991J3 911 GT3 (22091108172).jpg', 'porsche-boxster', 'porsche', idx, own), true)
  assert.equal(C.titleConflicts('File:2012 Porsche Boxster S.jpg', 'porsche-boxster', 'porsche', idx, own), false)
})

check('имя модели из группы обязательно в названии категории: «Cayman 987 S» не принимает «Porsche 987 Boxster S» (совпадала только буква S)', () => {
  const node = { id: 'cay', label: 'Cayman 987 S', codeName: '987 S', brandName: 'Porsche', year: 2006 }
  const req = C.identityWords('porsche-cayman', ['porsche'])
  assert.deepEqual(req, ['cayman'])
  assert.equal(C.matchCategory(node, 'Category:Porsche 987 Boxster S', ['porsche'], req).ok, false)
  assert.equal(C.matchCategory(node, 'Category:Porsche 987 Cayman S', ['porsche'], req).ok, true)
  // без обязательных слов (старое поведение) чужая категория проходила
  assert.equal(C.matchCategory(node, 'Category:Porsche 987 Boxster S', ['porsche']).ok, true)
})

check('выбор моделей для наполнения: по умолчанию без готового файла; --upgrade дособирает прежние и ошибочные; без категорий не пересматриваем; --force — все', () => {
  const { selectModels } = require('./fill-gallery-commons')
  const order = ['a', 'b', 'c', 'd', 'e', 'f'].map(k => [k, []])
  const report = {
    a: { nodes: [{ node: 'a1', category: 'Category:X' }] },                         // готова прежней политикой (есть файл)
    b: { nodes: [{ node: 'b1', category: 'Category:Y' }] },                         // была пустой, но категория нашлась
    c: { nodes: [{ node: 'c1', category: null }, { node: 'c2', category: null }] }, // категории нет ни у одного узла
    d: { policy: 'attribution', nodes: [{ node: 'd1', category: 'Category:Z' }] },  // уже обработана новой политикой
    e: { error: 'HTTP 500' },                                                       // прошлый раз была ошибка
  }
  const exists = k => k === 'a' || k === 'd'
  const names = o => selectModels(order, { report, exists, ...o }).map(x => x[0])
  assert.deepEqual(names({}), ['b', 'e', 'f'])
  assert.deepEqual(names({ upgrade: true }), ['a', 'b', 'e', 'f'])
  assert.deepEqual(names({ force: true }), ['a', 'b', 'c', 'd', 'e', 'f'])
})

check('ссылка на лицензию: http → https, недостающая строится по названию CC BY / CC BY-SA, голое «Attribution» не берётся', () => {
  assert.equal(C.licenseLink('CC BY-SA 3.0', 'http://creativecommons.org/licenses/by-sa/3.0/'), 'https://creativecommons.org/licenses/by-sa/3.0/')
  assert.equal(C.licenseLink('CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0'), 'https://creativecommons.org/licenses/by-sa/4.0')
  assert.equal(C.licenseLink('CC BY 4.0', ''), 'https://creativecommons.org/licenses/by/4.0/')
  assert.equal(C.licenseLink('CC BY-SA 3.0 de', ''), 'https://creativecommons.org/licenses/by-sa/3.0/de/')
  assert.equal(C.licenseLink('Attribution', ''), '')
  assert.equal(C.licenseLink('Public domain', ''), '')
  assert.equal(C.acceptablePhoto(photo({ license: 'Attribution' }), { allowAttribution: true }), false)
  assert.equal(C.acceptablePhoto(photo({ license: 'CC BY 2.0', licenseUrl: '' }), { allowAttribution: true }), true)
  assert.equal(C.toGalleryImage({ ...photo({ license: 'CC BY-SA 3.0' }), thumbUrl: 'u', url: 'u', licenseUrl: 'http://creativecommons.org/licenses/by-sa/3.0/' }, z3c).credit.licenseUrl, 'https://creativecommons.org/licenses/by-sa/3.0/')
})

console.log(`\nПройдено проверок: ${passed}${process.exitCode ? ' — ЕСТЬ ПРОВАЛЫ' : ' — все'}`)
