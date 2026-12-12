"""
Finance Embeddings Plugin for Narad.
Provides CPU-only, no-egress text embedding via ONNX model from GitHub Release.
"""
import asyncio
import hashlib
import logging
import os
from pathlib import Path
from typing import Any

# Lazy imports - onnxruntime and tokenizers are optional dependencies
ort = None
np = None
_cache_dir = None

logger = logging.getLogger("narad.finance_embeddings")

RELEASE_URL = "https://github.com/sdachary/finance-embeddings/releases/download/finance-embeddings%40v1"
MODEL_FILENAME = "model.onnx"
TOKENIZER_FILENAME = "tokenizer.json"

INPUT_NAMES = ["input_ids", "attention_mask"]
OUTPUT_NAME = "sentence_embedding"
EMBEDDING_DIM = 384
MAX_SEQ_LEN = 256


def _get_cache_dir() -> Path:
    """Get cache directory, creating it lazily."""
    global _cache_dir
    if _cache_dir is None:
        _cache_dir = Path(os.environ.get("NARAD_DATA_DIR", "/data")) / "finance_embeddings"
        try:
            _cache_dir.mkdir(parents=True, exist_ok=True)
        except PermissionError:
            # Fallback to temp dir for tests
            import tempfile
            _cache_dir = Path(tempfile.gettempdir()) / "narad_finance_embeddings"
            _cache_dir.mkdir(parents=True, exist_ok=True)
    return _cache_dir


def _ensure_deps():
    """Import heavy dependencies on first use."""
    global ort, np
    if ort is None:
        import onnxruntime as _ort
        import numpy as _np
        ort = _ort
        np = _np


class Tokenizer:
    """Lightweight tokenizer using the shipped tokenizer.json (rust-tokenizers compatible)."""
    
    def __init__(self, tokenizer_path: Path):
        import json as _json
        with open(tokenizer_path) as f:
            self._data = _json.load(f)
        
        self.vocab = self._data.get("model", {}).get("vocab", {})
        self.special_tokens = {
            "[CLS]": self.vocab.get("[CLS]", 101),
            "[SEP]": self.vocab.get("[SEP]", 102),
            "[PAD]": self.vocab.get("[PAD]", 0),
            "[UNK]": self.vocab.get("[UNK]", 100),
            "[MASK]": self.vocab.get("[MASK]", 103),
        }
        
        self._use_rust_tokenizers = False
        try:
            from tokenizers import Tokenizer as HFTokenizer
            self._hf_tokenizer = HFTokenizer.from_file(str(tokenizer_path))
            self._use_rust_tokenizers = True
        except ImportError:
            logger.warning("tokenizers library not available, using fallback tokenization")
    
    def encode(self, texts: list[str], max_length: int = MAX_SEQ_LEN) -> dict[str, list[list[int]]]:
        if self._use_rust_tokenizers:
            encoded = self._hf_tokenizer.encode_batch(texts)
            input_ids = []
            attention_mask = []
            for enc in encoded:
                ids = enc.ids[:max_length]
                mask = [1] * len(ids)
                pad_len = max_length - len(ids)
                ids = ids + [self.special_tokens["[PAD]"]] * pad_len
                mask = mask + [0] * pad_len
                input_ids.append(ids)
                attention_mask.append(mask)
            return {"input_ids": input_ids, "attention_mask": attention_mask}
        else:
            return self._fallback_encode(texts, max_length)
    
    def _fallback_encode(self, texts: list[str], max_length: int) -> dict[str, list[list[int]]]:
        cls_id = self.special_tokens["[CLS]"]
        sep_id = self.special_tokens["[SEP]"]
        pad_id = self.special_tokens["[PAD]"]
        unk_id = self.special_tokens["[UNK]"]
        
        input_ids = []
        attention_mask = []
        
        for text in texts:
            words = text.lower().split()
            ids = [cls_id]
            for w in words[:max_length - 2]:
                ids.append(self.vocab.get(w, unk_id))
            ids.append(sep_id)
            
            mask = [1] * len(ids)
            pad_len = max_length - len(ids)
            ids = ids + [pad_id] * pad_len
            mask = mask + [0] * pad_len
            input_ids.append(ids[:max_length])
            attention_mask.append(mask[:max_length])
        
        return {"input_ids": input_ids, "attention_mask": attention_mask}


class FinanceEmbeddingsPlugin:
    """
    Plugin that loads the ONNX model and provides embedding inference.
    Not a BasePlugin - it's a service used by the /api/embed endpoint.
    """
    
    name = "finance_embeddings"
    version = "1.0.0"
    
    def __init__(self, config: dict[str, Any], state_manager):
        self.config = config
        self.state = state_manager
        self._session = None
        self._tokenizer = None
        self._model_loaded = False
        self._load_lock = asyncio.Lock()
    
    async def initialize(self) -> None:
        _ensure_deps()
        async with self._load_lock:
            if self._model_loaded:
                return
            
            cache_dir = _get_cache_dir()
            model_path = cache_dir / MODEL_FILENAME
            tokenizer_path = cache_dir / TOKENIZER_FILENAME
            
            if not model_path.exists():
                await self._download_asset(MODEL_FILENAME, model_path)
            if not tokenizer_path.exists():
                await self._download_asset(TOKENIZER_FILENAME, tokenizer_path)
            
            self._session = ort.InferenceSession(
                str(model_path),
                providers=["CPUExecutionProvider"],
                sess_options=ort.SessionOptions()
            )
            self._session.disable_fallback()
            
            input_names = [i.name for i in self._session.get_inputs()]
            output_names = [o.name for o in self._session.get_outputs()]
            
            if set(input_names) != set(INPUT_NAMES):
                raise RuntimeError(f"Model inputs {input_names} != expected {INPUT_NAMES}")
            if OUTPUT_NAME not in output_names:
                raise RuntimeError(f"Model output {OUTPUT_NAME} not in {output_names}")
            
            self._tokenizer = Tokenizer(tokenizer_path)
            self._model_loaded = True
            logger.info("Finance embeddings model loaded: %s", model_path)
    
    async def _download_asset(self, filename: str, dest: Path) -> None:
        import httpx
        url = f"{RELEASE_URL}/{filename}"
        logger.info("Downloading %s to %s", url, dest)
        
        # GitHub serves a release asset as a 302 to a signed asset URL, so
        # the redirect has to be followed or the download fails on the 302.
        async with httpx.AsyncClient(timeout=300, follow_redirects=True) as client:
            async with client.stream("GET", url) as resp:
                resp.raise_for_status()
                with open(dest, "wb") as f:
                    async for chunk in resp.aiter_bytes(8192):
                        f.write(chunk)
        
        logger.info("Downloaded %s (%s bytes)", filename, dest.stat().st_size)
    
    def embed(self, texts: list[str]) -> list[list[float]]:
        _ensure_deps()
        if not self._model_loaded:
            raise RuntimeError("Model not initialized. Call initialize() first.")
        
        batch = self._tokenizer.encode(texts, MAX_SEQ_LEN)
        
        feed = {
            "input_ids": np.array(batch["input_ids"], dtype=np.int64),
            "attention_mask": np.array(batch["attention_mask"], dtype=np.int64),
        }
        
        outputs = self._session.run(None, feed)
        embeddings = outputs[0]
        
        norms = np.linalg.norm(embeddings, axis=1)
        if not np.allclose(norms, 1.0, atol=1e-4):
            logger.warning("Embeddings not unit norm (norms: %s), re-normalising", norms)
            embeddings = embeddings / np.clip(norms[:, None], 1e-9, None)
        
        return embeddings.tolist()
    
    async def embed_async(self, texts: list[str]) -> list[list[float]]:
        return await asyncio.to_thread(self.embed, texts)


_plugin_instance = None


def get_finance_embeddings(config=None, state_manager=None) -> FinanceEmbeddingsPlugin:
    global _plugin_instance
    if _plugin_instance is None:
        _plugin_instance = FinanceEmbeddingsPlugin(config or {}, state_manager)
    return _plugin_instance


async def initialize_finance_embeddings(config=None, state_manager=None) -> None:
    plugin = get_finance_embeddings(config, state_manager)
    await plugin.initialize()


def hash_user_id(user_id: str) -> str:
    return hashlib.sha256(user_id.encode()).hexdigest()[:16]