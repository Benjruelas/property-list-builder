import { InlineDropdown } from './InlineDropdown'

/**
 * Status/stage picker for lead & deal detail.
 * Section title matches Tags / Notes; menu chrome matches InlineDropdown (pipeline-dropdown).
 *
 * @param {{ id: string, label: string, color?: string }[]} options
 */
export function EntityStatusPicker({
  value,
  onChange,
  options = [],
  label = 'Status',
  disabled = false,
  className,
}) {
  return (
    <div className={className}>
      {label ? (
        <div className="lead-detail-section-title mb-2.5">{label}</div>
      ) : null}
      <InlineDropdown
        value={value}
        onChange={onChange}
        options={options}
        showLabel={false}
        disabled={disabled}
        placeholder="Select…"
      />
    </div>
  )
}

export default EntityStatusPicker
