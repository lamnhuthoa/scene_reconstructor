import { useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useDropzone } from 'react-dropzone'
import { uploadImages } from '../services/api'

const MAX_FILES = 100
const MAX_SIZE = 10 * 1024 * 1024
const TRAINING_PRESETS = [
  {
    key: 'quick',
    label: 'Quick',
    iterations: 7000,
    description: 'Fast preview; useful for rough checks and lower-end GPUs.',
  },
  {
    key: 'standard',
    label: 'Standard',
    iterations: 15000,
    description: 'Balanced speed and quality for everyday reconstructions.',
  },
  {
    key: 'high',
    label: 'High Quality',
    iterations: 30000,
    description: 'Best quality target; the common 3DGS benchmark regimen.',
  },
  {
    key: 'ultra',
    label: 'Ultra',
    iterations: 50000,
    description: 'Maximum quality; finer geometry and detail with PPISP post-processing.',
  },
] as const

export default function UploadPage() {
  const navigate = useNavigate()
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [trainingIterations, setTrainingIterations] = useState<number>(30000)

  const onDrop = useCallback((acceptedFiles: File[]) => {
    setError(null)
    const combined = [...selectedFiles, ...acceptedFiles].slice(0, MAX_FILES)
    setSelectedFiles(combined)

    const newPreviews: string[] = []
    let loaded = 0
    combined.forEach((file) => {
      const reader = new FileReader()
      reader.onload = () => {
        newPreviews[combined.indexOf(file)] = reader.result as string
        loaded++
        if (loaded === combined.length) setPreviews([...newPreviews])
      }
      reader.readAsDataURL(file)
    })
  }, [selectedFiles])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp'] },
    maxFiles: MAX_FILES,
    maxSize: MAX_SIZE,
  })

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index))
    setPreviews((prev) => prev.filter((_, i) => i !== index))
  }

  const handleSubmit = async () => {
    if (selectedFiles.length === 0) return
    setIsUploading(true)
    setError(null)
    try {
      const response = await uploadImages(selectedFiles, trainingIterations)
      navigate(`/processing/${response.job_id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setIsUploading(false)
    }
  }

  const handleClear = () => {
    setSelectedFiles([])
    setPreviews([])
    setError(null)
  }

  const totalSize = selectedFiles.reduce((s, f) => s + f.size, 0)

  return (
    <div className="mx-auto">
      <div className="text-center mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">
          Reconstruct a Gaussian Splat Scene
        </h1>
        <p className="text-gray-600">
          Upload a multi-view capture with overlapping images of the same object or scene.
        </p>
      </div>

      <div
        {...getRootProps()}
        className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
          isDragActive
            ? 'border-gray-900 bg-gray-50'
            : 'border-gray-300 hover:border-gray-400'
        }`}
      >
        <input {...getInputProps()} />
        <svg className="w-10 h-10 mx-auto text-gray-400 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        {isDragActive ? (
          <p className="text-gray-600">Drop images here...</p>
        ) : (
          <>
            <p className="text-gray-600 mb-1">
              Drag and drop images here, or click to select
            </p>
            <p className="text-sm text-gray-400">
              JPG, PNG, WebP — up to {MAX_FILES} images, 10 MB each
            </p>
          </>
        )}
      </div>

      {selectedFiles.length > 0 && (
        <div className="mt-6 border border-gray-200 rounded-xl p-6 bg-white">
          <div className="flex flex-col lg:flex-row gap-6">
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-gray-600">
                  {selectedFiles.length} image{selectedFiles.length > 1 ? 's' : ''} selected
                  {' · '}
                  {(totalSize / 1024).toFixed(0)} KB total
                  {selectedFiles.length >= 4 && (
                    <span className="ml-2 px-2 py-0.5 bg-blue-50 text-blue-700 text-xs rounded-full">
                      Multi-view ready
                    </span>
                  )}
                </p>
                <button
                  onClick={handleClear}
                  disabled={isUploading}
                  className="text-sm text-gray-500 hover:text-gray-700 disabled:opacity-50"
                >
                  Clear all
                </button>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                {previews.map((src, idx) => (
                  <div key={idx} className="relative group aspect-square bg-gray-100 rounded-lg overflow-hidden">
                    <img src={src} alt={`Preview ${idx}`} className="w-full h-full object-cover" />
                    <button
                      onClick={() => removeFile(idx)}
                      disabled={isUploading}
                      className="absolute top-1 right-1 w-6 h-6 bg-black/60 text-white rounded-full text-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-0"
                    >
                      ×
                    </button>
                    <span className="absolute bottom-1 left-1 text-[10px] bg-black/50 text-white px-1.5 rounded">
                      {idx + 1}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:w-96 shrink-0">
              <div className="mb-4">
                <h3 className="text-sm font-medium text-gray-900 mb-2">Training quality</h3>
                <div className="grid grid-cols-1 gap-3">
                  {TRAINING_PRESETS.map((preset) => {
                    const active = trainingIterations === preset.iterations
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => setTrainingIterations(preset.iterations)}
                        disabled={isUploading}
                        className={`text-left rounded-lg border p-3 transition-colors ${
                          active
                            ? 'border-gray-900 bg-gray-50'
                            : 'border-gray-200 hover:border-gray-400'
                        } disabled:opacity-50`}
                      >
                        <p className="font-medium text-gray-900">
                          {preset.label} · {preset.iterations.toLocaleString()}
                        </p>
                        <p className="text-xs text-gray-600 mt-1">
                          {preset.description}
                        </p>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={handleClear}
                  disabled={isUploading}
                  className="flex-1 px-6 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 disabled:opacity-50 whitespace-nowrap"
                >
                  Clear
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={isUploading || selectedFiles.length === 0}
                  className="flex-1 px-6 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-800 disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {isUploading ? (
                    <>
                      <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      Uploading...
                    </>
                  ) : (
                    'Start training'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-red-600 text-sm">{error}</p>
        </div>
      )}

      <div className="mt-8 p-6 bg-gray-100 rounded-xl">
        <h3 className="font-medium text-gray-900 mb-2">Tips for best results:</h3>
        <ul className="text-sm text-gray-600 space-y-1">
          <li>• Capture one static object or scene with high overlap between neighboring views</li>
          <li>• Walk around the subject in a smooth orbit and keep lighting consistent</li>
          <li>• Avoid reflective, transparent, or moving subjects</li>
          <li>• Include at least 4 images, and 8-16 usually works better</li>
        </ul>
      </div>
    </div>
  )
}
