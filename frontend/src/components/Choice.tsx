/** One option of a group: a radio button that looks like a card. */
export default function Choice({
  name,
  title,
  description,
  checked,
  disabled,
  onSelect,
}: {
  name: string
  title: string
  description: string
  checked: boolean
  disabled?: boolean
  onSelect: () => void
}) {
  return (
    <label
      className={`flex flex-col items-center justify-center rounded-lg border px-4 py-3 text-center transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-jade ${
        checked ? 'border-jade bg-jade-tint' : 'border-line bg-white'
      } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-jade'}`}
    >
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} className="sr-only" />
      <span className="text-sm font-medium">{title}</span>
      <span className="mt-1 text-xs leading-relaxed text-ink-soft">{description}</span>
    </label>
  )
}
