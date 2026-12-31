import {
  Questionnaire,
  QuestionnaireItem,
  QuestionnaireTitle,
  QuestionnaireChoices,
  QuestionnaireChoice,
} from '@/components/ui/questionnaire'
import { parseQuestion } from '../../shared/production/questions'

type Props = {
  question: string
  hideTitle?: boolean
  onPick: (answer: string) => void
}

// The composer remains the only place to submit or edit an answer.
export function AgentQuestion({ question, hideTitle, onPick }: Props) {
  const parsed = parseQuestion(question)
  if (!parsed) return null
  return (
    <Questionnaire key={question} onSubmit={(event) => event.preventDefault()}>
      <QuestionnaireItem name="answer" className="gap-1.5">
        <QuestionnaireTitle className={hideTitle ? 'sr-only' : 'mb-1! text-[13px] wrap-anywhere'}>
          {parsed.question}
        </QuestionnaireTitle>
        <QuestionnaireChoices className="grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-1.5">
          {parsed.choices.map((answer) => (
            <QuestionnaireChoice
              key={answer}
              value={answer}
              className="min-h-9 gap-2 px-2.5 py-2 text-[13px] wrap-anywhere"
              onChange={(event) => {
                if (event.currentTarget.checked) onPick(answer)
              }}
            >
              {answer}
            </QuestionnaireChoice>
          ))}
        </QuestionnaireChoices>
      </QuestionnaireItem>
    </Questionnaire>
  )
}
