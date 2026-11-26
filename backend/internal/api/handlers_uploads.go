package api

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/go-chi/chi/v5"
)

const maxUploadSize = 25 << 20 // 25 MiB

var safeExtRegex = regexp.MustCompile(`^\.[a-zA-Z0-9]{1,10}$`)

// Only raster image types safe to render inline; NEVER allow text/html or image/svg+xml inline.
var safeInlineMIMEs = map[string]bool{
	"image/png":  true,
	"image/jpeg": true,
	"image/gif":  true,
	"image/webp": true,
}

func (s *Server) handleUpload(w http.ResponseWriter, r *http.Request) {
	if s.storage == nil {
		writeError(w, http.StatusServiceUnavailable, "object storage not configured")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxUploadSize)
	if err := r.ParseMultipartForm(maxUploadSize); err != nil {
		writeError(w, http.StatusBadRequest, "file too large (max 25MB)")
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "missing 'file' form field")
		return
	}
	defer file.Close()

	// Sniff actual MIME type from the first 512 bytes rather than trusting client headers.
	sniffBuf := make([]byte, 512)
	n, readErr := io.ReadFull(file, sniffBuf)
	if readErr != nil && readErr != io.EOF && readErr != io.ErrUnexpectedEOF {
		writeError(w, http.StatusBadRequest, "failed to read uploaded file")
		return
	}
	sniffBuf = sniffBuf[:n]
	detectedCT := http.DetectContentType(sniffBuf)
	contentType := "application/octet-stream"
	if safeInlineMIMEs[detectedCT] {
		contentType = detectedCT
	}

	// Use 128-bit cryptographically random object keys to prevent enumeration.
	randBytes := make([]byte, 16)
	if _, err := rand.Read(randBytes); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to generate object key")
		return
	}
	ext := strings.ToLower(filepath.Ext(header.Filename))
	if !safeExtRegex.MatchString(ext) {
		ext = ""
	}
	id := s.ids.Next()
	objectKey := fmt.Sprintf("uploads/%s%s", hex.EncodeToString(randBytes), ext)

	combinedReader := io.MultiReader(bytes.NewReader(sniffBuf), file)
	url, err := s.storage.Upload(r.Context(), objectKey, combinedReader, header.Size, contentType)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to upload file")
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"id":           fmt.Sprintf("%d", id),
		"filename":     filepath.Base(header.Filename),
		"content_type": contentType,
		"size":         header.Size,
		"url":          url,
		"object_key":   objectKey,
	})
}

func (s *Server) handleServeMedia(w http.ResponseWriter, r *http.Request) {
	if s.storage == nil {
		writeError(w, http.StatusNotFound, "media storage unavailable")
		return
	}
	objectKey := strings.TrimPrefix(chi.URLParam(r, "*"), "/")
	if objectKey == "" || strings.Contains(objectKey, "..") {
		writeError(w, http.StatusBadRequest, "invalid object key")
		return
	}

	reader, contentType, size, err := s.storage.Get(r.Context(), objectKey)
	if err != nil {
		writeError(w, http.StatusNotFound, "file not found")
		return
	}
	defer reader.Close()

	// Strict sandboxing headers to prevent stored XSS on same-origin media serving.
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")

	if safeInlineMIMEs[contentType] {
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Content-Disposition", "inline")
	} else {
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filepath.Base(objectKey)))
	}
	w.Header().Set("Content-Length", fmt.Sprintf("%d", size))
	_, _ = io.Copy(w, reader)
}
