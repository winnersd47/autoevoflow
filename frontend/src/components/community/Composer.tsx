'use client'

import React from 'react'
import { Send } from 'lucide-react'
import { Notice, Spinner } from './ui'

interface Props {
  value: string
  onChange: (v: string) => void
  onSubmit: () => void
  max: number
  busy?: boolean
  submitLabel?: string
  placeholder?: string
  rows?: number
  error?: string
  inputRef?: React.RefObject<HTMLTextAreaElement>
  id?: string
}

export function Composer({ value, onChange, onSubmit, max, busy, submitLabel = 'Отправить', placeholder, rows = 4, error, inputRef, id }: Props) {
  const count = Array.from(value).length
  const over = count > max
  return (
    <div id={id}>
      <textarea
        ref={inputRef}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); if (!busy && value.trim() && !over) onSubmit() }
        }}
        rows={rows}
        placeholder={placeholder}
        className="input-base resize-y min-h-[96px]"
        aria-label={placeholder ?? 'Текст сообщения'}
      />
      <div className="flex items-center justify-between gap-3 mt-2">
        <span className={`text-xs ${over ? 'text-danger' : 'text-text-muted'}`}>
          {count}/{max} · Ctrl+Enter — отправить
        </span>
        <button className="btn-primary" disabled={busy || !value.trim() || over} onClick={onSubmit}>
          {busy ? <Spinner /> : <Send className="w-4 h-4" />}
          {submitLabel}
        </button>
      </div>
      {error && <Notice kind="error" className="mt-3">{error}</Notice>}
    </div>
  )
}
