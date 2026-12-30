FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    MPLBACKEND=Agg \
    MPLCONFIGDIR=/tmp/matplotlib \
    DUALRADAR_MAP_CACHE_DIR=/app/data

WORKDIR /app

# No pip download cache is retained in the image.
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY generate_map.py service.py ./
COPY data/ ./data/

# Use the bundled Natural Earth dataset. The renderer only downloads it when absent.
RUN mkdir -p /app/data && \
    python -c "from pathlib import Path; from generate_map import download_natural_earth; download_natural_earth(Path('/app/data'))"

EXPOSE 8080
CMD ["python", "service.py"]
