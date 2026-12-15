package extdist

import "embed"

// FS embeds all Chrome extension source files.
//
//go:embed all:files
var FS embed.FS
