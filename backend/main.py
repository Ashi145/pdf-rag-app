import os
import shutil
import traceback

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from pdf_processor import chunk_text, extract_text_from_pdf
from rag_engine import (
    delete_document,
    embed_texts,
    generate_answer,
    get_gemini_client,
    list_documents,
    query_chunks,
    store_chunks,
)

UPLOAD_DIR = "./uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

app = FastAPI(title="PDF RAG API")


@app.get("/")
def health_check():
    return {"status": "ok"}


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class QueryRequest(BaseModel):
    question: str
    api_key: str


class DeleteRequest(BaseModel):
    source: str


@app.post("/upload")
async def upload_pdf(file: UploadFile = File(...), api_key: str = Form("")):
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are allowed")

    if not api_key:
        raise HTTPException(status_code=400, detail="API key is required")

    file_path = os.path.join(UPLOAD_DIR, file.filename)
    with open(file_path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    try:
        text = extract_text_from_pdf(file_path)
        if not text.strip():
            raise HTTPException(status_code=400, detail="No text could be extracted from the PDF")

        chunks = chunk_text(text)
        client = get_gemini_client(api_key)
        embeddings = embed_texts(client, chunks)
        store_chunks(chunks, embeddings, file.filename)

        return {
            "filename": file.filename,
            "chunks": len(chunks),
            "text_length": len(text),
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/query")
async def query_pdf(req: QueryRequest):
    if not req.api_key:
        raise HTTPException(status_code=400, detail="API key is required")

    try:
        client = get_gemini_client(req.api_key)
        results = query_chunks(client, req.question)
        answer = generate_answer(client, req.question, results)

        return {
            "answer": answer,
            "sources": [
                {
                    "source": r["metadata"]["source"],
                    "chunk": r["document"][:200] + "..." if len(r["document"]) > 200 else r["document"],
                    "relevance": round(1 - r["distance"], 3),
                }
                for r in results
            ],
        }
    except Exception as e:
        traceback.print_exc()
        msg = str(e)
        if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
            raise HTTPException(status_code=429, detail="API quota exceeded. Wait a minute and try again.")
        raise HTTPException(status_code=500, detail=msg)


@app.get("/documents")
async def get_documents():
    return {"documents": list_documents()}


@app.delete("/documents")
async def remove_document(req: DeleteRequest):
    delete_document(req.source)
    return {"deleted": req.source}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
