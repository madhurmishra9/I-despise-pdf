// What each kind of tool input accepts, and how to talk about it.
import type { InputKind } from '../tools/types';

export interface InputSpec { accept: string; ok: (f: File) => boolean; one: string; many: string; add: string }

export const INPUTS: Record<InputKind, InputSpec> = {
  pdf: { accept: 'application/pdf,.pdf', ok: (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name), one: 'PDF file', many: 'PDF files', add: 'Add PDFs' },
  image: { accept: 'image/*,.heic,.heif', ok: (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(f.name), one: 'image', many: 'images', add: 'Add images' },
  text: { accept: 'text/plain,.txt,.text,.log', ok: (f) => f.type === 'text/plain' || /\.(txt|text|log)$/i.test(f.name), one: 'text file', many: 'text files', add: 'Add text files' },
  markdown: { accept: 'text/markdown,text/plain,.md,.markdown,.txt', ok: (f) => /markdown/.test(f.type) || /\.(md|markdown|txt)$/i.test(f.name), one: 'Markdown file', many: 'Markdown files', add: 'Add Markdown files' },
  csv: { accept: 'text/csv,text/tab-separated-values,.csv,.tsv', ok: (f) => /csv|tab-separated/.test(f.type) || /\.(csv|tsv)$/i.test(f.name), one: 'CSV file', many: 'CSV files', add: 'Add CSV files' },
  epub: { accept: 'application/epub+zip,.epub', ok: (f) => f.type === 'application/epub+zip' || /\.epub$/i.test(f.name), one: 'EPUB book', many: 'EPUB books', add: 'Add books' },
  any: { accept: '', ok: () => true, one: 'file', many: 'files', add: 'Add files' },
  audio: { accept: 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.weba', ok: (f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba)$/i.test(f.name), one: 'audio file', many: 'audio files', add: 'Add audio' },
  video: { accept: 'video/*,.mp4,.webm,.mov,.m4v,.mkv', ok: (f) => f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv)$/i.test(f.name), one: 'video', many: 'videos', add: 'Add videos' },
  media: { accept: 'audio/*,video/*,.mp3,.wav,.m4a,.ogg,.opus,.flac,.mp4,.webm,.mov,.mkv', ok: (f) => /^(audio|video)\//.test(f.type) || /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|mp4|webm|mov|m4v|mkv)$/i.test(f.name), one: 'audio or video file', many: 'audio or video files', add: 'Add media' },
  json: { accept: 'application/json,.json,.geojson,.txt', ok: (f) => /json/.test(f.type) || /\.(json|geojson|txt)$/i.test(f.name), one: 'JSON file', many: 'JSON files', add: 'Add JSON files' },
  svg: { accept: 'image/svg+xml,.svg', ok: (f) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name), one: 'SVG file', many: 'SVG files', add: 'Add SVG files' },
  zip: { accept: 'application/zip,.zip,.tar,.gz,.tgz', ok: (f) => /zip|tar|gzip/.test(f.type) || /\.(zip|tar|gz|tgz)$/i.test(f.name), one: 'archive', many: 'archives', add: 'Add archives' },
  docx: { accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', ok: (f) => /\.docx$/i.test(f.name) || /wordprocessingml/.test(f.type), one: 'Word document (.docx)', many: 'Word documents', add: 'Add documents' },
  pptx: { accept: '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation', ok: (f) => /\.pptx$/i.test(f.name) || /presentationml/.test(f.type), one: 'PowerPoint file (.pptx)', many: 'PowerPoint files', add: 'Add presentations' },
  xlsx: { accept: '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv', ok: (f) => /\.(xlsx|csv)$/i.test(f.name) || /spreadsheetml|csv/.test(f.type), one: 'spreadsheet (.xlsx or .csv)', many: 'spreadsheets', add: 'Add spreadsheets' },
  html: { accept: 'text/html,.html,.htm', ok: (f) => f.type === 'text/html' || /\.html?$/i.test(f.name), one: 'HTML file', many: 'HTML files', add: 'Add HTML files' },
  gif: { accept: 'image/gif,.gif', ok: (f) => f.type === 'image/gif' || /\.gif$/i.test(f.name), one: 'GIF', many: 'GIFs', add: 'Add GIFs' },
  code: { accept: '', ok: () => true, one: 'code file', many: 'code files', add: 'Add files' },
};

