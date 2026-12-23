# The Math Behind the Models

A model looks like software. Underneath, it is arithmetic: **vectors** (ordered lists of numbers), **matrices** (2D grids of numbers), **slopes** (how fast an output changes), and **probability distributions** (chances that add up to 1) arranged in a loop. Four ideas carry almost everything you will meet for the rest of this track, and you do not need a math degree to hold them — just shape intuition and three simple formulas.

This is the on-ramp between "I can move data around in NumPy" and "I understand what a neural network is doing." We stay application-first: each idea shows up at the moment a model actually uses it. If you want the formal treatment, the GATE notes linked at the end go deeper.

```callout
**In one sentence:** a model is a chain of matrix multiplies and nonlinearities (curved functions that go beyond straight lines) whose error is a slope we can follow downhill, and whose outputs are a probability distribution over choices.
```

## Before we start

You do not need calculus or linear algebra before reading this page — we build every idea from basic arithmetic. It helps to know two Python ideas from [Python Data Essentials](../tutorials/python-data.md): an **array** is a grid of numbers, and **`.shape`** tells you its dimensions (such as `(3, 4)` for 3 rows and 4 columns). Everything else is introduced step by step below.

## Four ideas, one forward pass

Every model in this curriculum — a decision tree, a neural network, a Transformer — is assembled from the same four ingredients. Learn what each one *does*, and the architecture diagrams stop being decoration.

| Idea | What it is | Where you meet it |
|---|---|---|
| **Vector** | An ordered list of numbers with meaning | **Embeddings** (meaning vectors), **attention scores** (relevance weights) |
| **Matrix** | A batch of dot products, or a linear map | Layer weights, projections |
| **Derivative / gradient** | A slope; the direction of steepest increase | **Backprop** (passing error backward), gradient descent |
| **Probability** | A distribution over outcomes | Softmax, sampling, loss |

Here is the loop they form. Read it top to bottom, then follow the dashed edge back:

```mermaid
graph TD
    X[/"Input<br/>vector"/] --> L("Linear<br/>layer")
    L --> A("Activation")
    A --> S("Softmax")
    S --> P[/"Probabilities"/]
    P --> LOSS("Loss vs.<br/>target")
    LOSS -.->|"gradient"| L
```

The forward pass is vectors and matrices. The backward pass is calculus. The output is probability. That is the whole page in one picture.

## Vectors are meaning

A **vector** is just an ordered list of numbers:

$$
\mathbf{x} = \begin{pmatrix} 3 \\ 1 \\ 4 \end{pmatrix}.
$$

Its **dimension** is how many numbers it holds — three here, 1,536 for a typical text embedding. The individual numbers are called **components** or **features**.

The operation that makes vectors useful is the **dot product**: multiply matching components and add the results.

$$
\mathbf{a}\cdot\mathbf{b} = \sum_i a_i b_i.
$$

For $\mathbf{a}=(1,2)$ and $\mathbf{b}=(2,1)$:

$$
\mathbf{a}\cdot\mathbf{b} = (1)(2) + (2)(1) = 4.
$$

That is a single number, and it measures **agreement**. If the components point the same way, the products are positive and the sum is large. If they point in opposite directions, the sum is negative. If they are unrelated, the positives and negatives cancel toward zero.

Raw dot products are unfair to long vectors, so we usually divide by both lengths. The **norm** of a vector is its length, $\lVert\mathbf{a}\rVert=\sqrt{\mathbf{a}\cdot\mathbf{a}}$, and **cosine similarity** is:

$$
\cos(\mathbf{a},\mathbf{b}) = \frac{\mathbf{a}\cdot\mathbf{b}}{\lVert\mathbf{a}\rVert\,\lVert\mathbf{b}\rVert}.
$$

Cosine similarity always lands between $-1$ and $1$: $1$ means the same direction, $0$ means perpendicular (unrelated), $-1$ means opposite. That is exactly the number a search engine computes when it asks whether two **embeddings** (vectors encoding text meaning) are about the same thing. It is also the number behind attention scores in a **Transformer** (the neural architecture behind modern language models): a "looking-for" vector (**query**) dotted with "available-here" vectors (**keys**) tells the model which tokens are relevant to which.

> An embedding is a vector where *direction* encodes meaning. "How do I reset my password?" and "I forgot my login" should point in nearly the same direction, even though they share few words.

You do not need to visualize 1,536 dimensions. You need the one habit: **similar meaning → high cosine similarity**.

## Matrices are batched dot products

A **matrix** is a grid of numbers, written with its shape as rows × columns. A $2\times 3$ matrix has two rows and three columns. When a matrix multiplies a vector, each output component is the dot product of one matrix row with that vector:

$$
\begin{pmatrix} 2 & 1 \\ 0 & 3 \end{pmatrix}
\begin{pmatrix} 1 \\ 2 \end{pmatrix}
=
\begin{pmatrix} (2)(1)+(1)(2) \\ (0)(1)+(3)(2) \end{pmatrix}
=
\begin{pmatrix} 4 \\ 6 \end{pmatrix}.
$$

So a matrix is not a mysterious object — it is a stack of dot products waiting to happen. That is why a neural network layer is written as:

$$
\mathbf{z} = W\mathbf{x} + \mathbf{b}.
$$

`W` holds the **weights**, `b` the **biases**, and the result `z` is the layer's output before an activation function. The shape rule is the contract:

- If $W$ is $(m \times n)$ and $\mathbf{x}$ is $(n)$, the output is $(m)$.
- In a batch, if $X$ is $(batch \times n)$ and $W$ is $(m \times n)$, you compute $XW^\top$ to get $(batch \times m)$.

The transpose $W^\top$ just swaps rows and columns so the inner dimensions line up. When a neural network throws a shape error, this is the rule it is complaining about — not the maths, the bookkeeping. The Neural Networks tutorial's shape-debugging example is entirely this paragraph in practice.

### Trade-offs: dot product vs. cosine similarity

| Measure | What it captures | Use when | Skip when |
|---|---|---|---|
| **Raw dot product** ($\mathbf{a}\cdot\mathbf{b}$) | Direction **and** vector length | Inside Transformer attention scores or neural layers where magnitude carries confidence | Comparing documents of different lengths (longer vectors get unfairly high scores) |
| **Cosine similarity** | Direction **only** (always $-1$ to $1$) | Semantic search and matching text embeddings regardless of length | Vector magnitude itself encodes importance (such as word counts) |

## Calculus: the slope tells you which way to move

Training a model means making its error smaller. To do that you need to know which direction makes the error go *up*, so you can walk the other way.

The **derivative** is a slope: how much the output changes when the input nudges slightly. For a simple function:

$$
f(w) = w^2 \quad\Rightarrow\quad f'(w) = 2w.
$$

At $w=3$ the slope is $6$: increase $w$ a little and the output rises about six times as fast. At $w=-3$ the slope is $-6$: increase $w$ and the output falls. A slope is a local instruction — *push this way to go up*.

A model has many parameters at once, so we collect their slopes into a **gradient**: a vector pointing in the direction of steepest increase. To reduce the loss, step in the opposite direction:

$$
w \leftarrow w - \eta\,\frac{\partial L}{\partial w}.
$$

That is **gradient descent** — the entire training loop of the Neural Networks tutorial, written in one line. The **learning rate** $\eta$ (eta) scales the step. Too small and training crawls; too large and you leap over the minimum and oscillate or diverge.

You will see the **chain rule** everywhere, because models are functions of functions. If $L$ depends on $g$, which depends on $w$, then:

$$
\frac{\partial L}{\partial w} = \frac{\partial L}{\partial g}\cdot\frac{\partial g}{\partial w}.
$$

**Backpropagation** is the chain rule applied layer by layer: each layer multiplies the gradient arriving from above by its own local slope. You do not need to derive it by hand to use **PyTorch** (a popular Python library for training neural networks), because PyTorch computes it automatically — the slope is simply passed backward through the same graph used in the forward pass.

## Probability: scores become choices

A classifier or language model does not output a decision. It outputs a **score** for every possible answer, called a **logit**. Logits are unbounded — any real number — so we squash them into probabilities that are positive and sum to one. The standard tool is **softmax**:

$$
\text{softmax}(z_i) = \frac{e^{z_i}}{\sum_j e^{z_j}}.
$$

For logits $(2, 1, 0)$:

$$
\frac{(7.389,\ 2.718,\ 1.000)}{11.107} \approx (0.665,\ 0.245,\ 0.090).
$$

The highest score wins most of the probability mass, but every option keeps a nonzero chance. That is exactly how a language model picks the next token: one softmax over the vocabulary, then sample from the distribution. **Temperature** divides the logits before softmax — a low temperature sharpens the distribution toward the top choice, a high one flattens it toward randomness.

Two summary statistics matter as much as the distribution itself. **Expectation** is the weighted average outcome, $E[X]=\sum_i x_i P(x_i)$.

**Variance** is the average squared distance from that average. Both matter because a model's score is itself a random variable: run the same evaluation twice and it will wobble. Knowing the variance tells you whether a two-point improvement is real or noise.

The loss that trains a classifier is built from probability too. **Cross-entropy** for the correct class $c$ is:

$$
L = -\log p_c.
$$

If the model gives the right answer probability $0.9$, the loss is about $0.11$. If it gives it $0.1$, the loss is about $2.30$. Confident and wrong is expensive; that is the behaviour we want to punish.

## Putting it together

Trace one forward pass and name the idea at each step:

| Step | What happens | Idea |
|---|---|---|
| 1 | Text becomes an embedding vector | Vector |
| 2 | A layer computes $W\mathbf{x}+\mathbf{b}$ | Matrix |
| 3 | A nonlinearity keeps **representational power** (ability to bend beyond straight lines) | Activation |
| 4 | Logits become probabilities via softmax | Probability |
| 5 | Loss measures distance from the target | Probability + calculus |
| 6 | Gradients flow back through the chain rule | Derivative |

Nothing here is specific to Transformers or even to deep learning. A linear regression is steps 1, 2, and 6. A classifier adds 4 and 5. A Transformer adds attention, which is dot products with learned queries and keys — the same vector operation from the top of this page, run many times in parallel.

## Common pitfalls

| Symptom | Likely cause | Fix |
|---|---|---|
| Shape mismatch on a matrix multiply | Inner dimensions do not agree | Check $(m\times n)\cdot(n)\to(m)$; transpose if needed |
| Multiplying arrays element-wise when you meant a dot product | Used `*` instead of `@` or `np.dot` | `A @ x` for matrix math, `A * x` for element-wise |
| Similarity scores outside $[-1,1]$ | Forgot to normalize by the norms | Divide by $\lVert a\rVert\lVert b\rVert$ for cosine |
| Loss increases after an update | Added the gradient instead of subtracting it | Gradient points uphill; descend with $w-\eta\nabla L$ |
| Loss explodes or becomes `nan` (Not a Number — numeric overflow) | Learning rate too large | Lower $\eta$ by 10× and retry |
| Probabilities do not sum to 1 | Used scores directly instead of softmax | Apply softmax over the full logit vector |
| Comparing logits across two models | Logits are unnormalized and model-specific | Compare probabilities or losses, not raw logits |
| A small metric gain disappears on rerun | Ignored variance / sampling noise | Repeat runs and report spread, not one number |

## Check yourself

```quiz
{
  "questions": [
    {
      "q": "Two embedding vectors have cosine similarity 0.95. What does that tell you?",
      "options": ["They have the same length", "They point in nearly the same direction", "Their dot product is 0.95", "They are identical vectors"],
      "answer": 1,
      "why": "Cosine similarity measures direction, not magnitude; 0.95 means the vectors are closely aligned."
    },
    {
      "q": "At the current weights the gradient of the loss is positive. Which update reduces the loss?",
      "options": ["w = w + learning_rate * gradient", "w = w - learning_rate * gradient", "w = w * gradient", "Keep w fixed and lower the learning rate"],
      "answer": 1,
      "why": "The gradient points uphill, so you subtract a scaled version of it to move downhill."
    },
    {
      "q": "A model's logits for three classes are (2, 1, 0). After softmax, which statement is true?",
      "options": ["The probabilities are (2, 1, 0)", "Each probability is 1/3", "The first class gets the most probability, and the three sum to 1", "The logits must be negative"],
      "answer": 2,
      "why": "Softmax preserves order and normalizes: about (0.665, 0.245, 0.090), which sums to 1."
    }
  ]
}
```

## Worked example

````worked
title: One step downhill

### Problem
Minimise $L(w)=(w-3)^2$ with gradient descent. Start at $w_0=0$ and use a learning rate of $\eta=0.1$. Where does the parameter land after two updates?

### Given
$L(w)=(w-3)^2$, $\eta=0.1$, $w_0=0$.

### Find
$w_2$, and the loss before and after.

### Step: Differentiate the loss
$$\frac{dL}{dw}=2(w-3).$$

### Step: Take the first step
At $w_0=0$ the gradient is $2(0-3)=-6$, so
$$w_1 = 0 - 0.1(-6) = 0.6.$$

### Step: Take the second step
At $w_1=0.6$ the gradient is $2(0.6-3)=-4.8$, so
$$w_2 = 0.6 - 0.1(-4.8) = 1.08.$$

### Answer
$w_2=1.08$. The loss falls from $L(0)=9$ to $L(1.08)\approx3.69$.

### Takeaway
The gradient points uphill, so training subtracts it. The learning rate sets how far each step travels — and notice the steps get smaller as the slope flattens toward the minimum at $w=3$.
````

## Glossary

- **Vector** — an ordered list of numbers; a point (or direction) in $n$-dimensional space.
- **Dot product** — the sum of matching component products; measures agreement between vectors.
- **Norm** — the length of a vector, $\sqrt{\mathbf{a}\cdot\mathbf{a}}$.
- **Cosine similarity** — the dot product normalized by both lengths; direction-only similarity in $[-1,1]$.
- **Matrix** — a grid of numbers; a linear map, or a batch of dot products.
- **Transpose** — swapping a matrix's rows and columns, written $A^\top$.
- **Derivative** — the instantaneous slope of a function.
- **Gradient** — the vector of partial derivatives; the direction of steepest increase.
- **Learning rate** — the step size in gradient descent, usually written $\eta$.
- **Gradient descent** — repeatedly stepping opposite the gradient to reduce a loss.
- **Logit** — an unnormalized score produced before softmax.
- **Softmax** — turns logits into a probability distribution that sums to 1.
- **Cross-entropy** — $-\log p_{\text{correct}}$; the standard classification loss.
- **Expectation / variance** — the average outcome, and the average squared spread around it.

## Wrapping up

Vectors measure similarity, matrices apply that similarity at scale, gradients say which way is downhill, and probability turns scores into choices. That is enough to read the equations in the Neural Networks and Transformers tutorials without treating them as symbols to memorize.

A good next step: in NumPy, take three short sentences, embed them, and print the $3\times3$ cosine-similarity matrix — you should see related sentences score high. Then implement the worked example's two updates in five lines and watch the loss fall. The Machine Learning Fundamentals tutorial picks up from here with the discipline that makes all of this trustworthy: never score a model on the data it trained on.

## Sources

- 3Blue1Brown, [Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab) — vectors, matrices, and linear transformations, visually.
- 3Blue1Brown, [Neural Networks](https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi) — gradient descent and backpropagation built from the chain rule.
- 3Blue1Brown, [Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr) — derivatives and integrals from first principles.
- Stanford CS231n, [Linear Classification](https://cs231n.github.io/linear-classify/) and [Optimization](https://cs231n.github.io/optimization-1/) — scores, softmax, cross-entropy, and gradient descent in one place.
- Goodfellow, Bengio, & Courville, [Deep Learning](https://www.deeplearningbook.org/), 2016 — chapters 2–4 cover the linear algebra, probability, and calculus this page uses.
- DocNest, [GATE DA: Linear Algebra Notes](../tutorials/gate-da-linear-algebra.md) — rank, eigenpairs, and the formal matrix toolkit.
- DocNest, [GATE DA: Probability & Statistics Notes](../tutorials/gate-da-probability-statistics.md) — distributions, estimation, and hypothesis tests.
- DocNest, [GATE DA: Calculus & Optimization Notes](../tutorials/gate-da-calculus-optimization.md) — derivatives, gradients, and optimization, formally.
