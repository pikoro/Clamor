package api

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/clamor-chat/clamor/internal/snowflake"
	"github.com/go-chi/chi/v5"
)

const maxJSONBodyBytes = 1 << 20 // 1 MiB

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if data != nil {
		_ = json.NewEncoder(w).Encode(data)
	}
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, maxJSONBodyBytes))
	return dec.Decode(dst)
}

func parseIDParam(r *http.Request, name string) (int64, error) {
	return snowflake.Parse(chi.URLParam(r, name))
}
