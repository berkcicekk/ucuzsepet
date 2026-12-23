# UcuzSepet: FastAPI + statik arayüz tek imajda.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    # Reverse proxy (Render vb.) arkasında gerçek istemci IP'si için; sadece güvenilen proxy'ye ayarla.
    FORWARDED_ALLOW_IPS=127.0.0.1

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app

# Root olmayan kullanıcıyla çalış (konteyner ele geçirilirse etkiyi sınırlar)
RUN useradd --create-home --uid 10001 appuser
USER appuser

EXPOSE 8000
# PORT'u platform verir (Render); yoksa 8000.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
