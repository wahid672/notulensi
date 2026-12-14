package webdist

import "embed"

// FS embeds the compiled frontend bundle (dist/*).
//
//go:embed all:dist
var FS embed.FS
