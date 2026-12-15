import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';
import { languageFor } from '../lib/utils';

// Bundle Monaco locally (no CDN) so the code viewer also works offline.
self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === 'json') return new JsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker();
    if (label === 'html') return new HtmlWorker();
    if (label === 'typescript' || label === 'javascript') return new TsWorker();
    return new EditorWorker();
  },
};
loader.config({ monaco });

// Generated files import packages Monaco can't see; hide those false-positive squiggles.
monaco.typescript.typescriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
monaco.typescript.typescriptDefaults.setCompilerOptions({ jsx: monaco.typescript.JsxEmit.ReactJSX, allowNonTsExtensions: true, target: monaco.typescript.ScriptTarget.ES2020 });

monaco.editor.defineTheme('foundry', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '4a525d', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'ff8a4c' },
    { token: 'string', foreground: 'a8e6ff' },
    { token: 'number', foreground: 'ffc247' },
    { token: 'type', foreground: 'e6eaee' },
    { token: 'tag', foreground: 'ff8a4c' },
    { token: 'attribute.name', foreground: '9aa3ad' },
  ],
  colors: {
    'editor.background': '#08090b',
    'editor.foreground': '#c5ccd3',
    'editorLineNumber.foreground': '#2c323a',
    'editorLineNumber.activeForeground': '#ff5b14',
    'editor.lineHighlightBackground': '#111418',
    'editor.selectionBackground': '#ff5b1440',
    'editorCursor.foreground': '#ff5b14',
    'editorIndentGuide.background1': '#161a1f',
  },
});

export default function CodeEditor({ path, value }: { path: string | null; value: string }) {
  return (
    <Editor
      path={path ?? undefined}
      value={value}
      language={path ? languageFor(path) : 'plaintext'}
      theme="foundry"
      options={{ readOnly: true, minimap: { enabled: false }, fontFamily: '"Geist Mono Variable", monospace', fontSize: 12.5, lineHeight: 20, scrollBeyondLastLine: false, smoothScrolling: true, padding: { top: 10 } }}
      loading={<div className="label p-4">Loading editor</div>}
    />
  );
}
