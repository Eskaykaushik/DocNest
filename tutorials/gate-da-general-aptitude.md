# GATE DA: General Aptitude Notes

**General Aptitude (GA)** is the fixed **15-mark** section shared across every GATE exam paper (including GATE DA). Even though it sits outside the 85-mark technical section, GA is worth more marks than Linear Algebra, Calculus, DBMS, ML, or AI individually—making it the highest-return section to protect with daily 15-minute practice.

```callout
**In one sentence:** GA questions are rarely difficult; they are short, fast, and expensive to guess blindly on because wrong **MCQs** (Multiple Choice Questions) subtract marks.
```

## Fundamentals: paper shape and question formats

GATE questions appear in three formats: **MCQs** (four choices, negative marking of `−1/3` or `−2/3`), **MSQs** (Multiple Select Questions, zero negative marking, all right choices required), and **NATs** (Numerical Answer Type, you type a number with zero negative marking). GA spans three compact skill areas:

| Area | Typical weight | What it tests |
| --- | --- | --- |
| **Verbal Ability** | 4–5 marks | Grammar, vocabulary, sentence completion, reading comprehension |
| **Numerical Ability** | 5–6 marks | Percentages, ratios, time-speed-distance, work, **data interpretation** (reading tables/charts) |
| **Reasoning** | 4–5 marks | Number series, analogies, coding-decoding, **syllogisms** (logical deduction), critical reasoning |

The exact mark breakdown shifts slightly each year, so practise all three areas rather than skipping one.

## Decision flow: handling a GA question under exam pressure

Because GA questions look tempting, the biggest score swing comes from verifying units and knowing when to skip an uncertain MCQ:

```mermaid
graph TD
    Q["Read GA Question<br/>& Check Format"] --> M("Verify Units, Base Value,<br/>or Venn Diagram")
    M --> F("MCQ or<br/>NAT/MSQ?")
    F -->|"NAT / MSQ<br/>(0 penalty)"| A1[/"Double-check rounding<br/>& submit best answer"/]
    F -->|"MCQ<br/>(negative marking)"| C("Eliminated 2+<br/>wrong options?")
    C -->|"Yes (confident)"| A2[/"Mark choice &<br/>move on fast"/]
    C -->|"No (pure guess)"| SK[/"Skip to protect<br/>positive marks"/]
```

## Verbal ability

Verbal questions test whether you read carefully in context rather than memorizing obscure dictionary lists. Pay attention to **collocation** (words that naturally pair together in English, such as *"make a decision"* rather than *"do a decision"*) and **connotation** (whether a word carries a positive, neutral, or critical tone):

| Question pattern | What to check first |
| --- | --- |
| **Error spotting** | Subject–verb agreement, verb tense consistency, articles (`a`/`an`/`the`), prepositions |
| **Sentence completion** | Match both grammatical fit (collocation) and sentence tone/contrast words (`however`, `despite`) |
| **Synonym / antonym** | Word **connotation** and the exact context of the sentence |
| **Reading comprehension** | Main point, valid inference, and the exact supporting line—never outside assumptions |

Always read the entire sentence before picking a blank. A word can be grammatically valid yet fail the author's tone.

## Numerical ability

Numerical GA problems recycle a handful of everyday quantitative patterns:

| Topic | Core rule in plain English |
| --- | --- |
| **Percentages** | Multiply by `(1 ± r/100)` rather than adding/subtracting raw percentages across steps |
| **Profit and loss** | Compute percentage profit or loss on **cost price** unless the problem specifies selling price |
| **Ratio** | Convert measurements to identical units (`km/h` vs `m/s`, hours vs minutes) before comparing |
| **Time and work** | Add work **rates** (`1/t₁ + 1/t₂`), never the times `t₁ + t₂` |
| **Speed and distance** | Average speed equals `Total Distance ÷ Total Time` (for equal distances, use the **harmonic mean** `2ab / (a + b)`) |
| **Data interpretation** | Read chart axes, units (`thousands` vs `lakhs`), and the base year before calculating |

Successive percentage changes multiply—they do not cancel out. A `20%` price hike followed by a `20%` discount leaves a `4%` net drop (`1.20 × 0.80 = 0.96`) because the discount applies to the larger intermediate price.

```callout
**NAT habit:** write the unit beside every intermediate number. Most GA numerical errors are unit conversions or wrong bases, not arithmetic slips.
```

## Reasoning and logic

Reasoning questions reward systematic sketches over intuition. A **syllogism** gives two or three **premises** (starting facts) and asks which **conclusion** must follow logically; **critical reasoning** asks you to spot an unstated **assumption** bridging evidence to a claim.

| Pattern | First move |
| --- | --- |
| **Number series** | Check step differences, then second differences, then ratios, then alternating odd/even rules |
| **Analogy** | Write the exact relationship between the first pair in one crisp sentence |
| **Coding-decoding** | Write the letter-to-number mapping (`A = 1, B = 2, …`) visibly on scratch paper |
| **Syllogism** | Draw **Venn diagrams** (overlapping circles); a valid conclusion must hold in **every** valid drawing |
| **Critical reasoning** | Identify the author's main conclusion first, then test which assumption is strictly required |

In syllogisms, *"All A are B"* never implies *"All B are A"*. A conclusion is only valid if it is forced across **all** possible circle overlaps—not just one convenient sketch.

## Trade-offs: exam strategy and calculation choices

| Choice | When to use it | When to avoid it |
| --- | --- | --- |
| **Attempt vs skip an MCQ** | Attempt when sure or down to 2 carefully reasoned options | Skip pure 4-way guesses to avoid `-1/3` or `-2/3` MCQ penalties |
| **Harmonic mean vs arithmetic mean** | Use harmonic mean `2v₁v₂ / (v₁ + v₂)` when distances are equal | Use ordinary weighted mean when travel *times* are equal |
| **Venn diagrams vs intuition** | Always sketch Venn circles on syllogisms ("All/Some/No") | Never trust what "sounds realistic" in real life—only what premises force |
| **15 min daily vs weekend cram** | Spend 15 minutes daily (5 verbal, 5 numerical, 5 reasoning) | Avoid last-week cramming, which fails to build reading and calculation speed |

## Common pitfalls

- Assuming a `10%` rise followed by a `10%` drop returns to the starting value (`1.10 × 0.90 = 0.99`, a `1%` loss).
- Averaging two speeds `(60 + 40) / 2` over equal distances instead of dividing total distance by total time.
- Confusing **percentage points** (subtracting two percentages directly, e.g., `25% − 20% = 5` percentage points) with **relative percent change** (`+25%` relative jump from `20%` to `25%`).
- Picking a plausible real-world statement in a syllogism instead of one strictly forced by the premises.
- Burning ten minutes on one tricky 2-mark puzzle while leaving easy 1-mark questions unread.

## Worked example

````worked
title: A rise and a fall that do not cancel

### Problem
A shop raises a price by 20% during a festival, then discounts the new price by 20% afterwards. What is the net change from the original price?

### Given
Original price $100$, multiplier $1.20$ on the way up, multiplier $0.80$ on the way down.

### Find
The final price and net percentage change.

### Step: Apply the two multipliers
$$100\times1.20=120,\qquad 120\times0.80=96.$$

### Step: Convert to a percentage
$$\frac{96-100}{100}\times100\%=-4\%.$$

### Answer
Final price $96$, a net change of $-4\%$.

### Takeaway
The two percentages act on different bases, so they do not cancel. The same base-rate habit appears in [Probability & Statistics](../tutorials/gate-da-probability-statistics.md).
````

## Practice questions

```quiz
{
  "questions": [
    {
      "q": "A price rises by $25\\%$ and is later cut by $20\\%$. What is the net percentage change from the start?",
      "options": ["$+5\\%$", "$0\\%$", "$-4\\%$", "$-5\\%$"],
      "answer": 1,
      "why": "$1.25 \\times 0.80 = 1.00$, so a $25\\%$ increase followed by a $20\\%$ discount returns to the original price ($0\\%$ net change)."
    },
    {
      "q": "A train covers the outbound journey at $60\\text{ km/h}$ and returns along the same route at $40\\text{ km/h}$. What is its average speed for the round trip?",
      "options": ["$48\\text{ km/h}$", "$50\\text{ km/h}$", "$52\\text{ km/h}$", "$45\\text{ km/h}$"],
      "answer": 0,
      "why": "Equal distances use the harmonic mean: $v_{\\text{avg}}=\\frac{2(60)(40)}{60+40}=\\frac{4800}{100}=48\\text{ km/h}$."
    },
    {
      "q": "Pipe A fills a tank in $6$ hours and Pipe B fills it in $12$ hours. Working together, how long do they take?",
      "options": ["$3$ hours", "$4$ hours", "$9$ hours", "$18$ hours"],
      "answer": 1,
      "why": "Combined rate $= \\frac{1}{6}+\\frac{1}{12}=\\frac{3}{12}=\\frac{1}{4}$ tank/hour, so the tank fills in $4$ hours."
    },
    {
      "q": "Premises: (1) All ML engineers write Python. (2) Some Python users write Rust. Which conclusion follows logically?",
      "options": ["Some ML engineers write Rust", "No ML engineers write Rust", "Every Python user is an ML engineer", "None of the above conclusions is forced by the premises"],
      "answer": 3,
      "why": "The set of Python users writing Rust might overlap completely outside the ML engineers subset, so neither positive nor negative Rust membership is forced."
    }
  ]
}
```

## Glossary

- **Premise** — a starting statement given as evidence inside a logical argument.
- **Conclusion** — the claim an argument derives or tries to establish.
- **Assumption** — an unstated condition required for the premises to support the conclusion.
- **Percentage point** — the direct arithmetic difference between two percentage figures (`25% − 20% = 5` percentage points).
- **Data interpretation** — extracting numerical answers accurately from tables, bar charts, pie charts, or line graphs.

## Wrapping up

Give General Aptitude fifteen focused minutes a day: five verbal, five numerical, and five reasoning. Track every mistake by pattern—unit slip, wrong base, or unforced syllogism leap—so those 15 marks turn into reliable early confidence in the exam hall.

## Sources

- [GATE 2026 official portal](https://gate2026.iitg.ac.in/)
- [GATE 2026 DA syllabus (official PDF)](https://gate2026.iitg.ac.in/doc/GATE2026_Syllabus/DA_2026_Syllabus.pdf)
- [R.S. Aggarwal, *A Modern Approach to Verbal & Non-Verbal Reasoning*](https://www.schandpublishing.com/)
