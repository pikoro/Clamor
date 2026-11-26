FROM golang:1.26-alpine AS builder
WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /clamor ./cmd/clamor

FROM alpine:3.21
RUN apk --no-cache add ca-certificates tzdata
WORKDIR /app
COPY --from=builder /clamor /app/clamor

EXPOSE 8080
EXPOSE 50000-50100/udp
ENTRYPOINT ["/app/clamor"]
