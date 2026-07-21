import { useState, useRef, useEffect } from 'react'
import './index.css'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000'

function App() {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('gemini_api_key') || '')
  const [apiKeyInput, setApiKeyInput] = useState(apiKey)
  const [documents, setDocuments] = useState([])
  const [uploading, setUploading] = useState(false)
  const [messages, setMessages] = useState([])
  const [query, setQuery] = useState('')
  const [querying, setQuerying] = useState(false)
  const [error, setError] = useState('')
  const [keySaved, setKeySaved] = useState(false)
  const [uploadStatus, setUploadStatus] = useState('')
  const fileInputRef = useRef(null)
  const chatEndRef = useRef(null)

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => {
    if (apiKey) fetchDocuments()
  }, [apiKey])

  const fetchDocuments = async () => {
    try {
      const res = await fetch(`${API_BASE}/documents`)
      const data = await res.json()
      setDocuments(data.documents)
    } catch {
      setDocuments([])
    }
  }

  const handleSaveKey = () => {
    const key = apiKeyInput.trim()
    if (!key) {
      setError('Please enter an API key')
      return
    }
    localStorage.setItem('gemini_api_key', key)
    setApiKey(key)
    setError('')
    setKeySaved(true)
    setTimeout(() => setKeySaved(false), 2000)
  }

  const getKey = () => localStorage.getItem('gemini_api_key') || ''

  const handleUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    const key = getKey()
    if (!key) {
      setError('Save your Gemini API key first — paste it in the sidebar and click Save')
      return
    }

    setUploading(true)
    setUploadStatus('Reading PDF...')
    setError('')

    const formData = new FormData()
    formData.append('file', file)
    formData.append('api_key', key)

    try {
      setUploadStatus('Extracting text...')
      const res = await fetch(`${API_BASE}/upload`, { method: 'POST', body: formData })
      setUploadStatus('Generating embeddings...')
      const data = await res.json()
      if (!res.ok) {
        const detail = data.detail || 'Upload failed'
        if (res.status === 429) throw new Error('API quota exceeded — wait a minute and re-upload')
        throw new Error(detail)
      }
      setMessages(prev => [...prev, { role: 'system', text: `Uploaded "${data.filename}" — ${data.chunks} chunks indexed.` }])
      setUploadStatus('')
      fetchDocuments()
    } catch (err) {
      setError(err.message)
      setUploadStatus('')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleQuery = async (e) => {
    e.preventDefault()
    if (!query.trim() || querying) return

    const key = getKey()
    if (!key) {
      setError('Save your Gemini API key first')
      return
    }

    const userMsg = { role: 'user', text: query }
    setMessages(prev => [...prev, userMsg])
    setQuery('')
    setQuerying(true)
    setError('')

    try {
      const res = await fetch(`${API_BASE}/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: userMsg.text, api_key: key }),
      })
      const data = await res.json()
      if (!res.ok) {
        const detail = data.detail || 'Query failed'
        if (res.status === 429) throw new Error('API quota exceeded — wait a minute and try again')
        throw new Error(detail)
      }
      setMessages(prev => [...prev, { role: 'assistant', text: data.answer, sources: data.sources }])
    } catch (err) {
      setError(err.message)
    } finally {
      setQuerying(false)
    }
  }

  const handleDelete = async (source) => {
    try {
      await fetch(`${API_BASE}/documents`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source }),
      })
      fetchDocuments()
    } catch {}
  }

  return (
    <div className="app">
      <header className="header">
        <h1>PDF RAG</h1>
        <p>Upload PDFs and ask questions about their content</p>
      </header>

      <div className="sidebar">
        <div className="api-key-section">
          <label>Gemini API Key</label>
          <div className="api-key-row">
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Paste your API key..."
              onKeyDown={(e) => e.key === 'Enter' && handleSaveKey()}
            />
            <button onClick={handleSaveKey} className={`btn btn-sm ${keySaved ? 'btn-success' : ''}`}>
              {keySaved ? 'Saved!' : 'Save'}
            </button>
          </div>
          {getKey() && <p className="key-status">Key is set</p>}
        </div>

        <div className="upload-section">
          <label>Upload PDF</label>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf"
            onChange={handleUpload}
            id="file-upload"
            hidden
          />
          <label htmlFor="file-upload" className={`upload-btn ${uploading ? 'disabled' : ''}`}>
            {uploadStatus || (uploading ? 'Uploading...' : 'Choose PDF')}
          </label>
          {!getKey() && <p className="upload-hint">Save your API key first</p>}
        </div>

        <div className="documents-section">
          <label>Documents ({documents.length})</label>
          {documents.length === 0 && <p className="empty">No documents yet</p>}
          {documents.map(doc => (
            <div key={doc} className="doc-item">
              <span title={doc}>{doc}</span>
              <button onClick={() => handleDelete(doc)} className="btn-icon" title="Delete">x</button>
            </div>
          ))}
        </div>
      </div>

      <main className="chat-area">
        {error && <div className="error-banner" onClick={() => setError('')}>{error}</div>}

        <div className="messages">
          {messages.length === 0 && (
            <div className="empty-chat">
              <p>Upload a PDF, then ask a question about it.</p>
            </div>
          )}
          {messages.map((msg, i) => (
            <div key={i} className={`message ${msg.role}`}>
              <div className="message-content">
                {msg.text}
                {msg.sources && (
                  <div className="sources">
                    <strong>Sources:</strong>
                    {msg.sources.map((s, j) => (
                      <div key={j} className="source-item">
                        <span className="source-name">{s.source}</span>
                        <span className="source-relevance">{(s.relevance * 100).toFixed(0)}% match</span>
                        <p className="source-chunk">{s.chunk}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {querying && <div className="message assistant"><div className="message-content thinking">Thinking...</div></div>}
          <div ref={chatEndRef} />
        </div>

        <form className="query-form" onSubmit={handleQuery}>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask a question about your PDFs..."
            disabled={querying}
          />
          <button type="submit" disabled={querying || !query.trim()}>
            Send
          </button>
        </form>
      </main>
    </div>
  )
}

export default App
