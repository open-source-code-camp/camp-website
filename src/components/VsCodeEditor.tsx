import { useMemo, useState } from 'react';
import CodeMirror, { keymap, Prec, type Statistics } from '@uiw/react-codemirror';
import { oneDark } from '@codemirror/theme-one-dark';
import { vscodeKeymap } from '@replit/codemirror-vscode-keymap';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { go } from '@codemirror/lang-go';
import { rust } from '@codemirror/lang-rust';
import { HelpCircle, Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { CP_LANGUAGE_FILES } from '../lib/cp-templates';
import type { CpLanguage } from '../types';

const SHORTCUT_ITEMS: ReadonlyArray<{ keys: string; desc: string }> = [
  { keys: 'Ctrl + Enter', desc: 'Run sample tests' },
  { keys: 'Ctrl + Shift + Enter', desc: 'Submit solution' },
  { keys: 'Ctrl + /', desc: 'Toggle line comment' },
  { keys: 'Alt + ↑ / ↓', desc: 'Move line up / down' },
  { keys: 'Shift + Alt + ↓', desc: 'Duplicate line down' },
  { keys: 'Ctrl + D', desc: 'Add next match cursor' },
  { keys: 'Ctrl + Shift + K', desc: 'Delete current line' },
  { keys: 'Ctrl + F / H', desc: 'Find & Replace' },
  { keys: 'Tab / Shift + Tab', desc: 'Indent / Outdent' },
];

function languageExtensionFor(language: CpLanguage) {
  switch (language) {
    case 'cpp':
    case 'c':
      return cpp();
    case 'python':
      return python();
    case 'java':
      return java();
    case 'javascript':
      return javascript();
    case 'typescript':
      return javascript({ typescript: true });
    case 'go':
      return go();
    case 'rust':
      return rust();
  }
}

export function VsCodeEditor({
  id = 'cp-source-code',
  language,
  value,
  onChange,
  onRunSamples,
  onSubmit,
  disabled = false,
  placeholder = 'Write your solution here...',
}: {
  id?: string;
  language: CpLanguage;
  value: string;
  onChange: (next: string) => void;
  onRunSamples?: () => void;
  onSubmit?: () => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [fontSize, setFontSize] = useState(14);
  const [expanded, setExpanded] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1 });
  const fileMeta = CP_LANGUAGE_FILES[language];
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

  const extensions = useMemo(() => {
    const runBinding = Prec.highest(
      keymap.of([
        {
          key: 'Mod-Enter',
          run: () => {
            onRunSamples?.();
            return Boolean(onRunSamples);
          },
        },
        {
          key: 'Mod-Shift-Enter',
          run: () => {
            onSubmit?.();
            return Boolean(onSubmit);
          },
        },
      ]),
    );
    return [
      runBinding,
      keymap.of([...vscodeKeymap]),
      languageExtensionFor(language),
    ];
  }, [language, onRunSamples, onSubmit]);

  const handleStats = (stats: Statistics) => {
    const lineNum = stats.line.number || 1;
    const colNum = Math.max(1, stats.selectionAsSingle.head - stats.line.from + 1);
    setCursorInfo((prev) =>
      prev.line === lineNum && prev.col === colNum ? prev : { line: lineNum, col: colNum },
    );
  };

  return (
    <div className='vscode-editor-shell' data-testid='vscode-editor'>
      <div className='vscode-titlebar'>
        <div className='vscode-tab active'>
          <span className='vscode-lang-badge'>{fileMeta.badge}</span>
          <span>{fileMeta.filename}</span>
        </div>

        <div className='vscode-toolbar-actions'>
          <button
            type='button'
            className='vscode-tool-btn'
            title='Insert starter template'
            disabled={disabled}
            onClick={() => onChange(fileMeta.template)}
          >
            <RotateCcw size={13} /> Template
          </button>
          <button
            type='button'
            className='vscode-tool-btn'
            aria-label='Decrease editor font size'
            disabled={fontSize <= 11}
            onClick={() => setFontSize((s) => Math.max(11, s - 1))}
          >
            <ZoomOut size={13} />
          </button>
          <span className='vscode-font-readout'>{fontSize}px</span>
          <button
            type='button'
            className='vscode-tool-btn'
            aria-label='Increase editor font size'
            disabled={fontSize >= 20}
            onClick={() => setFontSize((s) => Math.min(20, s + 1))}
          >
            <ZoomIn size={13} />
          </button>
          <button
            type='button'
            className={`vscode-tool-btn ${expanded ? 'is-open' : ''}`}
            title={expanded ? 'Compact editor height' : 'Expand editor height'}
            aria-label={expanded ? 'Compact editor' : 'Expand editor'}
            aria-pressed={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{expanded ? 'Compact' : 'Expand'}</span>
          </button>
          <button
            type='button'
            className={`vscode-tool-btn ${showShortcuts ? 'is-open' : ''}`}
            aria-expanded={showShortcuts}
            onClick={() => setShowShortcuts((v) => !v)}
          >
            <HelpCircle size={13} /> Shortcuts
          </button>
        </div>
      </div>

      {showShortcuts && (
        <div className='vscode-shortcuts-drawer' role='region' aria-label='VS Code editor shortcuts'>
          {SHORTCUT_ITEMS.map((item) => (
            <div className='vscode-shortcut-item' key={item.keys}>
              <kbd>{item.keys}</kbd>
              <span>{item.desc}</span>
            </div>
          ))}
        </div>
      )}

      <div
        className={`vscode-editor-surface ${expanded ? 'is-expanded' : ''}`}
        style={{ fontSize: `${fontSize}px` }}
        aria-label='Source code editor'
      >
        {isJsdom
          ? (
            <textarea
              id={id}
              aria-label='Source code'
              className='code-editor vscode-fallback-textarea'
              rows={expanded ? 24 : 15}
              required
              maxLength={30000}
              placeholder={placeholder}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  if (e.shiftKey) onSubmit?.();
                  else onRunSamples?.();
                }
              }}
              disabled={disabled}
            />
          )
          : (
            <CodeMirror
              id={id}
              value={value}
              height={expanded ? '580px' : '380px'}
              theme={oneDark}
              editable={!disabled}
              placeholder={placeholder}
              indentWithTab={true}
              extensions={extensions}
              basicSetup={{
                lineNumbers: true,
                highlightActiveLineGutter: true,
                foldGutter: true,
                dropCursor: true,
                allowMultipleSelections: true,
                indentOnInput: true,
                bracketMatching: true,
                closeBrackets: true,
                autocompletion: true,
                highlightActiveLine: true,
                highlightSelectionMatches: true,
                searchKeymap: true,
                history: true,
              }}
              onChange={onChange}
              onStatistics={handleStats}
            />
          )}
      </div>

      <div className='vscode-statusbar'>
        <span>
          Ln {cursorInfo.line}, Col {cursorInfo.col} · {value.length} / 30,000 chars
        </span>
        <span>
          {fileMeta.short} · Ctrl+Enter Run · Ctrl+Shift+Enter Submit
        </span>
      </div>
    </div>
  );
}
