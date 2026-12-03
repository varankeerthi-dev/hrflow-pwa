import React, { useRef, useState } from 'react'
import { formatTimeDisplay, convertShorthand, parseFlexibleTime } from '../../lib/timeUtils'

export default function TimeEditableCell({
  value,
  onChange,
  onShowPicker,
  disabled,
  backgroundColor,
  rowIdx,
  field,
  placeholder,
  error,
  scope = 'desktop'
}) {
  const [draftValue, setDraftValue] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [isHovered, setIsHovered] = useState(false)
  const draftRef = useRef('')
  const isEditingRef = useRef(false)
  const skipNextBlurRef = useRef(false)

  const displayValue = isEditing ? draftValue : (value ? formatTimeDisplay(value) : '')

  const focusNextCell = () => {
    setTimeout(() => {
      const nextField = field === 'inTime' ? 'outTime' : 'inTime'
      const nextRowIdx = field === 'outTime' ? rowIdx + 1 : rowIdx
      const nextInput = document.querySelector(`[data-row="${scope}-${nextRowIdx}"][data-field="${nextField}"]`)
      if (nextInput) {
        nextInput.focus()
      }
    }, 50)
  }

  const applyCommittedTime = (time24, { advance = false } = {}) => {
    skipNextBlurRef.current = true
    isEditingRef.current = false
    const formatted = formatTimeDisplay(time24)
    draftRef.current = formatted
    setDraftValue(formatted)
    setIsEditing(false)
    if (time24 !== value) {
      onChange(time24)
    }
    if (advance) {
      focusNextCell()
    }
  }

  const commitParsedTime = (val) => {
    isEditingRef.current = false
    if (!val || !val.trim()) {
      if (value) onChange('')
      draftRef.current = ''
      setDraftValue('')
      setIsEditing(false)
      return
    }
    const parsed = parseFlexibleTime(val)
    if (parsed) {
      if (parsed !== value) {
        onChange(parsed)
      }
      const formatted = formatTimeDisplay(parsed)
      draftRef.current = formatted
      setDraftValue(formatted)
      setIsEditing(false)
    } else {
      const fallback = value ? formatTimeDisplay(value) : ''
      draftRef.current = fallback
      setDraftValue(fallback)
      setIsEditing(false)
    }
  }

  const handleKeyDown = (e) => {
    if (disabled) return
    const key = e.key.toLowerCase()
    if (key === 'a' || key === 'p') {
      e.preventDefault()
      const period = key === 'a' ? 'AM' : 'PM'
      const time24 = convertShorthand(draftRef.current || draftValue, period)
      if (time24) {
        applyCommittedTime(time24, { advance: true })
      }
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      skipNextBlurRef.current = true
      commitParsedTime(draftRef.current || draftValue)
      focusNextCell()
    }
  }

  return (
    <div className="relative flex flex-col w-full gap-1">
      <div
        onMouseEnter={() => !disabled && setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`relative flex items-center rounded-md border min-h-[32px] transition-all ${
          error
            ? 'border-red-500 shadow-[0_0_0_1px_rgba(239,68,68,0.2)]'
            : isHovered && !isEditing
              ? 'border-gray-400 shadow-[0_1px_3px_rgba(0,0,0,0.05)]'
              : 'border-gray-200'
        }`}
        style={{
          backgroundColor: disabled
            ? '#f9fafb'
            : isHovered && !isEditing
              ? '#f3f4f6'
              : backgroundColor
        }}
      >
        <div className="flex-1 flex flex-col items-center min-w-0 py-0.5 cursor-text">
          <div className="relative w-full">
            <input
              type="text"
              value={displayValue}
              onChange={(e) => {
                const raw = e.target.value
                skipNextBlurRef.current = false
                isEditingRef.current = true
                draftRef.current = raw
                setDraftValue(raw)
                setIsEditing(true)
                if (e.nativeEvent?.inputType !== 'deleteContentBackward') {
                  const trimmed = raw.trim().toLowerCase()
                  if (/^\d{1,4}\s*[ap]$/.test(trimmed)) {
                    const period = trimmed.endsWith('p') ? 'PM' : 'AM'
                    const time24 = convertShorthand(trimmed, period)
                    if (time24) {
                      applyCommittedTime(time24, { advance: true })
                    }
                  }
                }
              }}
              onFocus={(e) => {
                const initial = value ? formatTimeDisplay(value) : ''
                skipNextBlurRef.current = false
                isEditingRef.current = true
                draftRef.current = initial
                setDraftValue(initial)
                setIsEditing(true)
                e.target.select()
              }}
              onBlur={() => {
                if (skipNextBlurRef.current || !isEditingRef.current) {
                  skipNextBlurRef.current = false
                  isEditingRef.current = false
                  setIsEditing(false)
                  return
                }
                commitParsedTime(draftRef.current)
              }}
              onKeyDown={handleKeyDown}
              disabled={disabled}
              data-row={`${scope}-${rowIdx}`}
              data-field={field}
              className="w-full bg-transparent border-none outline-none px-1.5 text-[13px] font-medium text-center tabular-nums text-gray-800 placeholder-gray-400/20 disabled:text-gray-400 h-7 cursor-text font-body"
              placeholder={placeholder || '--:--'}
            />
            {isEditing && (
              <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[10px] bg-gray-800 text-white px-2 py-0.5 rounded shadow-sm whitespace-nowrap pointer-events-none z-50 font-body">
                Type 08a for 08:00 AM, 1210p for 12:10 PM
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            if (!disabled) onShowPicker()
          }}
          disabled={disabled}
          className="pr-1.5 shrink-0 text-gray-400 hover:text-indigo-600 cursor-pointer text-xs"
          aria-label="Open time picker"
        >
          🕐
        </button>
      </div>
      {error && (
        <span className="text-[9px] text-red-500 font-bold uppercase leading-none text-center animate-in fade-in duration-300">
          {error}
        </span>
      )}
    </div>
  )
}
