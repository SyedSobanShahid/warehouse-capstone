FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Generate synthetic data if not present
RUN python data/generate_synthetic_data.py 2>/dev/null || true

# Train ML models if not present
RUN python -c "from core.ml.models import train_all_models; train_all_models()" 2>/dev/null || true

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
