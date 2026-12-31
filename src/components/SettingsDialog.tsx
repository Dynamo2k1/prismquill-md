import { useEffect, useRef, useState } from 'react'
import { Settings, X } from 'lucide-react'
import { useDialogFocus } from '../lib/focus'
import { errorMessage } from '../lib/errors'
import { EDITOR_FONT_SIZES, type Preferences } from '../lib/preferences'

type Props = {
  preferences: Preferences
  onChange: (next: Partial<Preferences>) => void
  autosave: boolean
  onToggleAutosave: () => void
  remoteImages: boolean
  onRemoteImages: (allowed: boolean) => void
  onClose: () => void
}

function languageName(code: string) {
  try { return new Intl.DisplayNames(undefined, { type: 'language' }).of(code) ?? code } catch { return code }
}

function Choice<Value extends string>({ label, value, options, onChange }: { label: string; value: Value; options: Array<[Value, string]>; onChange: (value: Value) => void }) {
  return (
    <label className="setting">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value as Value)}>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  )
}

function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="setting">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  )
}

export function SettingsDialog({ preferences, onChange, autosave, onToggleAutosave, remoteImages, onRemoteImages, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [languages, setLanguages] = useState<string[]>([])
  const [spelling, setSpelling] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const [cleared, setCleared] = useState(false)
  useDialogFocus(panel)
  useEffect(() => { panel.current?.focus() }, [])
  useEffect(() => { void window.prismquill.spellcheckLanguages().then(setLanguages) }, [])

  async function changeSpelling(language: string) {
    setSpelling({ busy: Boolean(language), error: null })
    try {
      await window.prismquill.setSpellcheck(language)
      onChange({ spellcheck: language })
      setSpelling({ busy: false, error: null })
    } catch (error) {
      setSpelling({ busy: false, error: errorMessage(error, 'The dictionary could not be loaded.') })
    }
  }

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="shortcut-sheet settings-sheet" role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1} ref={panel}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }}>
        <header>
          <Settings size={17} />
          <h2>Settings</h2>
          <button className="icon-button small" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </header>
        <div className="settings-body">
          <section>
            <h3>Appearance</h3>
            <Choice label="Theme" value={preferences.theme} options={[['system', 'Same as the system'], ['light', 'Light'], ['dark', 'Dark']]} onChange={(theme) => onChange({ theme })} />
            <Choice label="Reading font" value={preferences.readingFont} options={[['sans', 'Sans serif'], ['serif', 'Serif'], ['mono', 'Monospace']]} onChange={(readingFont) => onChange({ readingFont })} />
            <Choice label="Page width" value={preferences.readingWidth} options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide'], ['full', 'Full window']]} onChange={(readingWidth) => onChange({ readingWidth })} />
            <Choice label="Line spacing" value={preferences.lineSpacing} options={[['compact', 'Compact'], ['normal', 'Normal'], ['relaxed', 'Relaxed']]} onChange={(lineSpacing) => onChange({ lineSpacing })} />
            <Choice label="Editor text size" value={String(preferences.editorFontSize)} options={EDITOR_FONT_SIZES.map((size) => [String(size), `${size} px`])} onChange={(size) => onChange({ editorFontSize: Number(size) })} />
            <div className="setting">
              <span>Your own styles<small>A CSS file for the preview and the app. Changes show when you return to this window.</small></span>
              <button className="ghost-button" onClick={() => void window.prismquill.openCustomStyles()}>Edit custom.css</button>
            </div>
          </section>
          <section>
            <h3>Writing</h3>
            <Switch label="Autosave" hint="Saves one second after you stop typing." checked={autosave} onChange={onToggleAutosave} />
            <label className="setting">
              <span>Spell check<small>{spelling.error ?? (spelling.busy ? 'Getting the dictionary…' : 'Choosing a language downloads its dictionary once from Google. Your text never leaves this computer.')}</small></span>
              <select value={preferences.spellcheck} disabled={spelling.busy} onChange={(event) => void changeSpelling(event.target.value)}>
                <option value="">Off</option>
                {languages.map((code) => <option key={code} value={code}>{languageName(code)}</option>)}
              </select>
            </label>
          </section>
          <section>
            <h3>Privacy</h3>
            <Switch label="Keep earlier versions" hint="Up to 60 versions of each document for 60 days, only on this computer." checked={preferences.history}
              onChange={(history) => { void window.prismquill.enableHistory(history); onChange({ history }) }} />
            <div className="setting">
              <span>Kept versions<small>{cleared ? 'All kept versions were deleted.' : 'Your documents themselves are not touched.'}</small></span>
              <button className="ghost-button" disabled={cleared} onClick={() => {
                if (window.confirm('Delete all kept versions of all documents? This cannot be undone.')) void window.prismquill.clearHistory().then(() => setCleared(true))
              }}>Delete all versions</button>
            </div>
            <Switch label="Show images from the internet" hint="Loading one tells its server that you opened the file." checked={remoteImages} onChange={onRemoteImages} />
          </section>
        </div>
      </div>
    </div>
  )
}
