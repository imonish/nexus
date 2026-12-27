# The Nexus hub in a container. docker-compose.yml starts it together with Ollama.
# The laptop agents stay outside: they must see the laptop's own windows and programs.
FROM python:3.11-slim

# libgomp, libgl and libglib: PaddleOCR. tzdata: "every night at 02:00" is the owner's 02:00.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 libgl1 libglib2.0-0 tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements*.txt constraints.txt ./
# The wake word needs a microphone, so it does not belong in a container.
RUN grep -vE "^(openwakeword|sounddevice)" requirements-ai.txt > requirements-hub.txt \
    && pip install --no-cache-dir -r requirements-hub.txt

COPY . .

# Not as root. /data holds the database, photos and note index; the home folder the speech and
# OCR models. Both are volumes, so they outlive the container.
RUN useradd --create-home nexus && mkdir /data && chown nexus:nexus /data
USER nexus

EXPOSE 8000
CMD ["python", "-m", "hub"]
