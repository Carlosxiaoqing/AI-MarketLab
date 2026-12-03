FROM python:3.12-slim-bookworm
ENV HOME=/tmp XDG_CACHE_HOME=/tmp/.cache PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
WORKDIR /opt
COPY python_sandbox/requirements.lock /opt/requirements.lock
RUN pip install --no-cache-dir --only-binary=:all: --require-hashes -r /opt/requirements.lock
COPY python_sandbox/runner.py python_sandbox/network_broker.py /opt/
USER 65532:65532
WORKDIR /tmp
CMD ["python", "-I", "-u", "/opt/runner.py"]
