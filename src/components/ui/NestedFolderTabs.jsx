import React from 'react'

const DEFAULT_TAB_TONES = ['emerald', 'teal', 'amber', 'plum', 'coral']

/**
 * Nested borderless folder-style tabs with multi-hue OKLCH accents,
 * 7px top border radius, and a flat white active bottom edge connected to the page.
 */
export function NestedFolderTabs({
  tabs,
  activeTabId,
  onTabChange,
  ariaLabel = 'Section tabs',
  className = '',
  containerClassName = 'max-w-[1300px] mx-auto',
  rightContent = null,
}) {
  if (!tabs || tabs.length === 0) return null

  return (
    <div className={`nested-tabs-tray w-full shrink-0 ${className}`.trim()}>
      <div className={`nested-tabs-row ${containerClassName}`.trim()}>
        <div
          role="tablist"
          aria-label={ariaLabel}
          className="nested-tabs-list no-scrollbar min-w-0 flex-1"
        >
          {tabs.map((tab, index) => {
            const isActive = activeTabId === tab.id
            const tone = tab.tone || DEFAULT_TAB_TONES[index % DEFAULT_TAB_TONES.length]
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-tab-id={tab.id}
                aria-selected={isActive}
                onClick={() => onTabChange(tab)}
                className={`nested-tab nested-tab-${tone} ${isActive ? 'nested-tab-active' : ''}`}
              >
                {tab.icon && (
                  <span className="inline-flex shrink-0 items-center" aria-hidden="true">
                    {tab.icon}
                  </span>
                )}
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>
        {rightContent && (
          <div className="nested-tabs-right shrink-0">
            {rightContent}
          </div>
        )}
      </div>
    </div>
  )
}
