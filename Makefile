.PHONY: up down logs build test dev-backend dev-frontend build-desktop run-desktop

up:
	docker compose up -d --build

down:
	docker compose down

logs:
	docker compose logs -f

build:
	cd backend && go build -o bin/clamor ./cmd/clamor
	cd frontend && npm run build

build-desktop:
	cd frontend && npm run build
	cd desktop/src-tauri && cargo build --release

run-desktop: build-desktop
	./desktop/src-tauri/target/release/clamor-desktop

test:
	cd backend && go test -v ./...
	cd frontend && npm run build

dev-infra:
	docker compose up -d postgres redis rustfs

dev-backend:
	cd backend && go run ./cmd/clamor

dev-frontend:
	cd frontend && npm run dev
