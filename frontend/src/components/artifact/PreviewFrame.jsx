import { useMemo } from "react"
import {
  buildPreviewDocument,
  buildPreviewUrl,
  getPreviewOrigin,
} from "./artifact-utils"

export default function PreviewFrame({ files }) {
  const srcDoc = useMemo(() => buildPreviewDocument(files), [files])
  const previewUrl = useMemo(
    () => buildPreviewUrl(getPreviewOrigin(), srcDoc),
    [srcDoc]
  )

  if (previewUrl) {
    return (
      <iframe
        title="Artifact preview"
        src={previewUrl}
        referrerPolicy="no-referrer"
        className="h-full w-full border-0 bg-white"
      />
    )
  }

  // Fallback for environments without a configured preview origin. This is
  // still safe because the generated document gets an opaque sandbox origin.
  return (
    <iframe
      title="Artifact preview"
      srcDoc={srcDoc}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="h-full w-full border-0 bg-white"
    />
  )
}
