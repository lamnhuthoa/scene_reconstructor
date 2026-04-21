import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useJob } from '../hooks/useJob'
import { cancelJob } from '../services/api'
import LogPanel from '../components/LogPanel'

export default function ProcessingPage() {
  const { jobId } = useParams<{ jobId: string }>()
  const navigate = useNavigate()
  const [isCancelling, setIsCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  const { status, message, error } = useJob(jobId, {
    pollInterval: 2000,
    onComplete: () => {
      navigate(`/view/${jobId}`)
    },
  })

  useEffect(() => {
    if (!jobId) {
      navigate('/')
    }
  }, [jobId, navigate])

  if (error || status === 'failed' || status === 'cancelled') {
    const isCancelled = status === 'cancelled'
    return (
      <div className="max-w-6xl mx-auto py-12 px-4">
        <div className="text-center mb-8 mx-auto">
          <div className={`w-16 h-16 mx-auto mb-6 rounded-full flex items-center justify-center ${isCancelled ? 'bg-amber-100' : 'bg-red-100'}`}>
            <svg
              className={`w-8 h-8 ${isCancelled ? 'text-amber-600' : 'text-red-600'}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d={isCancelled ? 'M10 9v6m4-6v6m-7 4h10a2 2 0 002-2V7a2 2 0 00-2-2h-1l-1-1H9L8 5H7a2 2 0 00-2 2v10a2 2 0 002 2z' : 'M6 18L18 6M6 6l12 12'}
              />
            </svg>
          </div>
          <h2 className="text-xl font-semibold text-gray-900 mb-2">
            {isCancelled ? 'Processing Cancelled' : 'Processing Failed'}
          </h2>
          <p className="text-gray-600 mb-6 whitespace-pre-line text-left max-w-xl mx-auto">
            {error || message}
          </p>
          <div className="flex justify-center gap-3">
            <button
              onClick={() => navigate('/')}
              className="px-6 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-800"
            >
              Try Again
            </button>
            <button
              onClick={() => navigate('/jobs')}
              className="px-6 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
            >
              View All Jobs
            </button>
          </div>
        </div>
        <LogPanel jobId={jobId} title="Job logs" />
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto py-8 px-4">
      <div className="text-center mx-auto">
        <div className='flex flex-row items-center gap-4'>
          <div className="relative w-24 h-24">
            <div className="absolute inset-0 border-4 border-gray-200 rounded-full" />
            <div className="absolute inset-0 border-4 border-gray-900 rounded-full border-t-transparent animate-spin" />
            <div className="absolute inset-0 flex items-center justify-center">
              <svg
                className="w-10 h-10 text-gray-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
                />
              </svg>
            </div>
          </div>

          <div className='flex flex-col items-start'>
            <h2 className="text-xl font-semibold text-gray-900 mb-2">
              {status === 'uploaded'
                ? 'Preparing Job'
                : status === 'posing'
                  ? 'Estimating Camera Poses'
                  : 'Training 3DGRUT Scene'}
            </h2>
            <p className="text-gray-600 mb-4">{message}</p>
            {cancelError && (
              <p className="text-sm text-red-600 mb-3">{cancelError}</p>
            )}
            <p className="text-sm text-gray-400">
              Multi-view reconstruction can take several minutes depending on image
              count and GPU speed.
            </p>
          </div>
        </div>

        <div className="flex justify-between">
          <div className="mt-6 p-4 bg-gray-100 rounded-lg inline-block">
            <p className="text-xs text-gray-500">
              Job ID: <code className="bg-gray-200 px-1 rounded">{jobId}</code>
            </p>
          </div>

          {(status === 'uploaded' || status === 'posing' || status === 'training') && (
            <div className="mt-5">
              <button
                onClick={async () => {
                  if (!jobId || isCancelling) return
                  setIsCancelling(true)
                  setCancelError(null)
                  try {
                    await cancelJob(jobId)
                  } catch (err) {
                    setCancelError(err instanceof Error ? err.message : 'Failed to cancel job')
                  } finally {
                    setIsCancelling(false)
                  }
                }}
                disabled={isCancelling}
                className="px-5 py-2 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isCancelling ? 'Cancelling...' : 'Cancel Training'}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-8">
        <LogPanel jobId={jobId} title="Live backend logs" />
      </div>
    </div>
  )
}
