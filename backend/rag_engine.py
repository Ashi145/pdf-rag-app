import time

import chromadb
from google import genai
from google.genai.errors import ClientError

CHROMA_DIR = "./chroma_db"
COLLECTION_NAME = "pdf_documents"

chroma_client = chromadb.PersistentClient(path=CHROMA_DIR)
collection = chroma_client.get_or_create_collection(
    name=COLLECTION_NAME,
    metadata={"hnsw:space": "cosine"},
)


def get_gemini_client(api_key: str) -> genai.Client:
    return genai.Client(api_key=api_key)


def _retry(fn, retries=5, base_delay=10):
    for attempt in range(retries):
        try:
            return fn()
        except ClientError as e:
            if "429" in str(e) or "RESOURCE_EXHAUSTED" in str(e):
                if attempt < retries - 1:
                    delay = base_delay * (2 ** attempt)
                    time.sleep(delay)
                else:
                    raise
            else:
                raise


def embed_texts(client: genai.Client, texts: list[str]) -> list[list[float]]:
    batch_size = 20
    all_embeddings = []

    for i in range(0, len(texts), batch_size):
        batch = texts[i:i + batch_size]
        result = _retry(lambda b=batch: client.models.embed_content(
            model="gemini-embedding-001",
            contents=b,
        ))
        all_embeddings.extend([e.values for e in result.embeddings])
        if i + batch_size < len(texts):
            time.sleep(2)

    return all_embeddings


def store_chunks(chunks: list[str], embeddings: list[list[float]], source: str):
    ids = [f"{source}_{i}" for i in range(len(chunks))]
    metadatas = [{"source": source, "chunk_index": i} for i in range(len(chunks))]
    collection.upsert(ids=ids, documents=chunks, embeddings=embeddings, metadatas=metadatas)


def query_chunks(client: genai.Client, query: str, n_results: int = 5) -> list[dict]:
    query_embedding = embed_texts(client, [query])[0]
    results = collection.query(
        query_embeddings=[query_embedding],
        n_results=n_results,
        include=["documents", "metadatas", "distances"],
    )
    hits = []
    for doc, meta, dist in zip(
        results["documents"][0],
        results["metadatas"][0],
        results["distances"][0],
    ):
        hits.append({"document": doc, "metadata": meta, "distance": dist})
    return hits


def generate_answer(client: genai.Client, query: str, context_chunks: list[dict]) -> str:
    context = "\n\n---\n\n".join(
        f"[Source: {c['metadata']['source']}]\n{c['document']}"
        for c in context_chunks
    )
    prompt = f"""You are a helpful assistant. Answer the user's question based ONLY on the provided context from PDF documents.
If the context does not contain enough information to answer, say so clearly.

Context:
{context}

Question: {query}

Answer:"""

    def _call():
        return client.models.generate_content(
            model="gemini-1.5-flash",
            contents=prompt,
        )

    response = _retry(_call)
    return response.text


def list_documents() -> list[str]:
    all_data = collection.get(include=["metadatas"])
    sources = set()
    for meta in all_data["metadatas"]:
        sources.add(meta["source"])
    return sorted(sources)


def delete_document(source: str):
    all_data = collection.get(include=["metadatas"])
    ids_to_delete = [
        all_data["ids"][i]
        for i, meta in enumerate(all_data["metadatas"])
        if meta["source"] == source
    ]
    if ids_to_delete:
        collection.delete(ids=ids_to_delete)
