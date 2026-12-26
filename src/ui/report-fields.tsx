/** Fiche d'un exercice : résultat, autonomie, et analyse de l'erreur s'il y en a une. */
import { attemptResultLabels, autonomyLabels, errorCategoryCriteria, errorCategoryLabels, writingLabels } from '../domain/labels'
import { attemptResults, autonomyLevels, errorCategories, writingLevels, type Attempt, type Skill } from '../domain/schema'
import { VERIFY_AFTER_DAYS } from '../pedagogy/error-cycle'
import { needsAnalysis, type ExerciseReport } from '../pedagogy/practice-service'
import { CheckList, NumberField, SelectField, TextArea, type useDraft } from './components/fields'
import { Segmented } from './components/primitives'

export function Choice<T extends string>({ label, values, labels, value, onChange }: { label: string; values: readonly T[]; labels: Record<T, string>; value: T | null; onChange: (value: T) => void }) {
  return (
    <div>
      <p className="mb-1 text-sm font-medium text-muted">{label}</p>
      <Segmented label={label} value={value} options={values.map((v) => ({ value: v, label: labels[v] }))} onChange={onChange} />
    </div>
  )
}

export function ReportFields({ draft, set, skills }: { draft: ExerciseReport; set: ReturnType<typeof useDraft<ExerciseReport>>['set']; skills: Skill[] }) {
  return (
    <>
      <Choice label="Résultat" values={attemptResults} labels={attemptResultLabels} value={draft.result} onChange={set('result')} />
      <Choice label="Autonomie" values={autonomyLevels} labels={autonomyLabels} value={draft.autonomy} onChange={set('autonomy')} />
      <Choice label="Rédaction, si elle a été relue" values={writingLevels} labels={writingLabels} value={draft.writing} onChange={(v) => set('writing')(v === draft.writing ? null : v)} />
      <NumberField label="Durée réelle (min)" value={draft.minutes} onChange={set('minutes')} />
      {needsAnalysis(draft) && (
        <fieldset className="space-y-4 border-t border-line pt-4">
          <legend className="sr-only">Analyse de l’erreur</legend>
          <div>
            <SelectField
              label="Cause principale"
              value={draft.cause ?? ''}
              labels={{ '': 'À choisir', ...errorCategoryLabels }}
              onChange={(cause) => set('cause')(cause === '' ? null : cause)}
            />
            {draft.cause ? <p className="mt-1 text-sm text-muted">{errorCategoryCriteria[draft.cause]}</p> : <CauseHelp onChoose={set('cause')} />}
          </div>
          {skills.length > 1 && <CheckList legend="Compétences en cause" options={skills} value={draft.errorSkillIds ?? []} onChange={set('errorSkillIds')} />}
          <TextArea label="Ce qui n’a pas marché" value={draft.mistake} onChange={set('mistake')} />
          <TextArea label="Ce qu’il fallait faire" value={draft.correction} onChange={set('correction')} hint={
              skills.length > 0
                ? `Noté dans le carnet. L’erreur sera corrigée après deux exercices différents réussis seul, à ${VERIFY_AFTER_DAYS} jours d’écart.`
                : 'Noté dans le carnet d’erreurs, à revoir demain.'
            }
          />
        </fieldset>
      )}
    </>
  )
}

/** Choisir la cause par son critère plutôt que par son nom. */
function CauseHelp({ onChoose }: { onChoose: (cause: Attempt['cause']) => void }) {
  return (
    <details>
      <summary className="flex min-h-11 items-center text-[15px] font-medium text-accent">Comment trancher ?</summary>
      <ul className="divide-y divide-line rounded-xl bg-bg px-3">
        {errorCategories.map((category) => (
          <li key={category}>
            <button type="button" onClick={() => onChoose(category)} className="min-h-11 w-full py-2.5 text-left text-[15px] leading-snug">
              {errorCategoryCriteria[category]}
              <span className="block text-sm text-muted">{errorCategoryLabels[category]}</span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}
