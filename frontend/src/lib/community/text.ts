import crypto from 'crypto'
import { HttpError } from './http'

// Управляющие и «невидимые» символы (в т.ч. направление текста и нулевой ширины) вырезаем:
// ими маскируют спам и подделывают имена. Переводы строк и табуляция остаются.
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁠-⁤﻿]/g
const cpLen = (s: string) => Array.from(s).length

function checkLen(s: string, min: number, max: number, label: string): void {
  const n = cpLen(s)
  if (n < min) throw new HttpError(400, `${label}: минимум ${min} симв.`)
  if (n > max) throw new HttpError(400, `${label}: максимум ${max} симв.`)
}

// Однострочный текст (заголовки, причины). NFC, а не NFKC: NFKC превращает «№», «²», «³» в «No», «2», «3».
export function cleanLine(raw: unknown, min: number, max: number, label: string): string {
  const s = String(raw ?? '').normalize('NFC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
  checkLen(s, min, max, label)
  return s
}

export function cleanBody(raw: unknown, min: number, max: number, label: string): string {
  const s = String(raw ?? '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLE, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  checkLen(s, min, max, label)
  return s
}

export function countLinks(s: string): number {
  return (s.match(/(?:https?:\/\/|www\.)\S+/gi) ?? []).length
}

// Один и тот же символ 20+ раз подряд — флуд.
const FLOOD_RE = new RegExp('(\\S)\\1{19,}', 'u')
export function hasFlood(s: string): boolean {
  return FLOOD_RE.test(s)
}

// «Скелет» имени: кириллические двойники латиницы и похожие цифры сводятся к одному виду,
// чтобы нельзя было занять «Аdmin» (с русской «А») или «ad_min» рядом с «admin».
const LOOKALIKE: Record<string, string> = {
  'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'з': '3', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o',
  'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'і': 'l', 'ї': 'l', 'ј': 'j', 'ѕ': 's',
}
export function skeleton(name: string): string {
  return Array.from(name.normalize('NFKC').toLowerCase())
    .map(ch => LOOKALIKE[ch] ?? ch)
    .join('')
    .replace(/[._-]/g, '')
    .replace(/[i1|]/g, 'l')
    .replace(/0/g, 'o')
}

export function hashBody(s: string): string {
  return crypto.createHash('sha1').update(s.toLowerCase().replace(/\s+/g, ' ')).digest('hex').slice(0, 16)
}

// Краткая выдержка для списков: цитаты («> …») пропускаем.
export function excerptOf(body: string, max = 160): string {
  const plain = body
    .split('\n')
    .filter(l => !l.trimStart().startsWith('>'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  const chars = Array.from(plain)
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : plain
}
