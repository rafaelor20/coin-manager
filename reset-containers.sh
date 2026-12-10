#!/bin/bash
set -e

echo "=== Parando containers atuais e removendo volumes ==="
docker compose down -v --remove-orphans

echo "=== Subindo aplicação (com migrations e seed automáticos) ==="
docker compose up -d --build

echo "=== Aplicação iniciada com sucesso! Acesse http://localhost:8080 ==="
