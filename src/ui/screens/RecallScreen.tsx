/** Récitation du jour : les points de cours dus, l'un après l'autre, chapitres mélangés. */
import { useMemo } from 'react'
import { isRecallable } from '../../pedagogy/mastery'
import { RECALL_METHOD } from '../../pedagogy/method'
import { trainingOf } from '../../planning/training'
import { ButtonLink, Card, Empty, Page } from '../components/primitives'
import { RecallBody } from '../practice-sheets'
import { useWorkspace } from '../workspace'

export function RecallScreen() {
  const { ws, today, chapter, subject } = useWorkspace()
  const recall = useMemo(() => trainingOf(ws, today, () => 0).recall, [ws, today])
  const points = new Set(ws.knowledge.filter(isRecallable).map((k) => k.id))
  const done = new Set(ws.attempts.filter((a) => a.date === today && points.has(a.targetId)).map((a) => a.targetId)).size
  const [item] = recall
  const parent = item && chapter(item.chapterId)
  return (
    <Page back={{ to: '/', label: 'Aujourd’hui' }} title="Réciter" eyebrow={item && `${done + 1} sur ${done + recall.length}`}>
      {item ? (
        <>
          <p className="-mt-2 mb-5 text-[15px] text-muted">{RECALL_METHOD}</p>
          <Card>
            <p className="mb-3 text-sm text-muted">{[subject(parent?.subjectId ?? null)?.name, parent?.title].filter(Boolean).join(', ')}</p>
            <RecallBody key={item.id} item={item} />
          </Card>
        </>
      ) : (
        <Empty title={done > 0 ? 'Récitation terminée' : 'Rien à réciter aujourd’hui'} action={<ButtonLink to="/" variant="primary">Voir la suite du programme</ButtonLink>}>
          {done > 0 ? 'Un point raté revient demain. Un point exact revient de plus en plus tard.' : 'Les points de cours reviennent d’eux-mêmes avant que tu ne les oublies.'}
        </Empty>
      )}
    </Page>
  )
}
