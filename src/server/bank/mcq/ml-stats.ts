import type { McqQuestion } from "@/lib/types";
import { pick, randInt } from "../rng";
import { buildMcq, fmtNum, fraction, generatedMcq, staticMcq } from "./_kit";

// ───────────────────────────── Machine learning ─────────────────────────────

const ML = { category: "ml" as const };

export const mlMcqs: McqQuestion[] = [
  staticMcq({
    ...ML,
    id: "mcq-ml-learning-rate",
    title: "Diverging training loss",
    difficulty: 1,
    topics: ["gradient-descent", "optimization"],
    tags: ["ml", "math"],
    prompt:
      "You train a linear model with batch gradient descent. After a few steps the training loss jumps around and then grows to huge values. Which change is most likely to fix it?",
    correct: "Lower the learning rate",
    distractors: ["Train for more epochs", "Add more features", "Remove the bias term"],
    explanation:
      "A learning rate that is too large overshoots the minimum on every step, so the loss oscillates and diverges. More epochs or features do not change the step size that causes the blow-up.",
  }),
  staticMcq({
    ...ML,
    id: "mcq-ml-l1-sparsity",
    title: "Regularization that zeroes weights",
    difficulty: 1,
    topics: ["regularization"],
    tags: ["ml", "scikit-learn"],
    prompt:
      "You have 5,000 features and suspect only a few matter. Which regularization tends to drive many weights to exactly zero, giving a sparse model?",
    correct: "L1 (lasso)",
    distractors: ["L2 (ridge)", "Dropout", "Batch normalization"],
    explanation:
      "The L1 penalty has a corner at zero, so the optimum often sits exactly on it for unimportant features. L2 shrinks weights smoothly towards zero but rarely makes them exactly zero.",
  }),
  staticMcq({
    ...ML,
    id: "mcq-ml-scaling-leakage",
    title: "Scaling before the split",
    difficulty: 2,
    topics: ["data-leakage", "validation"],
    tags: ["ml", "scikit-learn", "data"],
    prompt:
      "A teammate standardizes every feature using the mean and standard deviation of the WHOLE dataset, then splits it into train and test sets. What is the problem?",
    correct: "Test-set statistics leak into training, so the test score is optimistic",
    distractors: [
      "Standardization makes tree-based models less accurate",
      "The model can no longer be trained with gradient descent",
      "Nothing: scaling does not look at the labels, so it cannot leak",
    ],
    explanation:
      "Any preprocessing fitted on data that includes the test set leaks information about it. Fit the scaler on the training split only (e.g. inside a pipeline) and apply it to the test split. Leakage does not need labels to bias the estimate.",
  }),
  generatedMcq({
    ...ML,
    id: "mcq-ml-precision-recall",
    title: "Precision and recall from counts",
    difficulty: 2,
    topics: ["evaluation-metrics", "classification"],
    tags: ["ml", "statistics"],
    generate: (rng) => {
      const tp = randInt(rng, 12, 90);
      const fp = randInt(rng, 3, 60);
      let fn = randInt(rng, 3, 60);
      if (fn === fp) fn += randInt(rng, 1, 9);
      const tn = randInt(rng, 200, 900);
      const askRecall = rng() < 0.5;
      const precision = fraction(tp, tp + fp);
      const recall = fraction(tp, tp + fn);
      const accuracy = fraction(tp + tn, tp + tn + fp + fn);
      const jaccard = fraction(tp, tp + fp + fn);
      const fnOverPos = fraction(fn, tp + fn);
      const fpOverPred = fraction(fp, tp + fp);
      const what = askRecall ? "recall" : "precision";
      return buildMcq(
        rng,
        `A fraud model is evaluated on ${tp + fp + fn + tn} transactions: ${tp} true positives, ${fp} false positives, ${fn} false negatives and ${tn} true negatives. What is its **${what}**?`,
        askRecall ? recall : precision,
        askRecall ? [precision, accuracy, jaccard, fnOverPos] : [recall, accuracy, jaccard, fpOverPred],
        askRecall
          ? `Recall = TP / (TP + FN) = ${tp} / ${tp + fn} = ${recall}: the share of actual fraud the model caught. Precision (${precision}) divides by everything it flagged instead.`
          : `Precision = TP / (TP + FP) = ${tp} / ${tp + fp} = ${precision}: the share of flagged transactions that really were fraud. Recall (${recall}) divides by all actual fraud instead.`,
      );
    },
  }),
  staticMcq({
    ...ML,
    id: "mcq-ml-softmax-shift",
    title: "Stable softmax",
    difficulty: 2,
    topics: ["softmax", "numerical-stability"],
    tags: ["ml", "math", "numpy"],
    prompt:
      "Computing softmax of the logits [1000, 1001, 1002] naively overflows. Implementations subtract the maximum logit from every logit before exponentiating. Why is that allowed?",
    correct: "Softmax is unchanged when the same constant is added to every logit",
    distractors: [
      "Subtracting the maximum only approximates softmax, but the error is small",
      "Softmax is unchanged when every logit is multiplied by the same constant",
      "Only the largest probability matters, and it stays the same",
    ],
    explanation:
      "exp(x_i − c) / Σ exp(x_j − c) = exp(x_i) / Σ exp(x_j): the factor exp(−c) cancels, so shifting is exact. Scaling the logits (temperature) does change the output.",
  }),
  staticMcq({
    ...ML,
    id: "mcq-ml-bagging-variance",
    title: "What bagging reduces",
    difficulty: 3,
    topics: ["ensembles", "bias-variance"],
    tags: ["ml", "scikit-learn", "statistics"],
    prompt:
      "A single deep decision tree fits the training data almost perfectly but its validation score changes a lot between random train/validation splits. Replacing it with a random forest of 300 such trees helps mainly because:",
    correct: "Averaging many decorrelated trees reduces variance",
    distractors: [
      "Averaging many trees reduces bias",
      "Each tree in the forest is shallower, so it underfits less",
      "Random forests minimize a different loss function than a single tree",
    ],
    explanation:
      "Deep trees have low bias and high variance. Bagging plus random feature subsets averages many roughly independent high-variance models, which cuts variance while keeping bias about the same. Boosting is the ensemble that mainly attacks bias.",
  }),
  staticMcq({
    ...ML,
    id: "mcq-ml-pr-vs-roc",
    title: "Metric for rare positives",
    difficulty: 3,
    topics: ["evaluation-metrics", "class-imbalance"],
    tags: ["ml", "statistics"],
    prompt:
      "Only 0.1% of your examples are positive. Two models have ROC AUC 0.97 and 0.98, but the team cares about how many flagged items are real positives across thresholds. Which summary metric fits best?",
    correct: "Precision–recall AUC (average precision)",
    distractors: ["Accuracy", "ROC AUC", "Mean squared error of the predicted probabilities"],
    explanation:
      "With extreme imbalance the false-positive rate stays tiny even when false positives outnumber true positives, so ROC AUC looks great. PR AUC is built from precision, which directly reflects how many flagged items are real.",
  }),
  staticMcq({
    ...ML,
    id: "mcq-ml-attention-scaling",
    title: "Why scale attention scores",
    difficulty: 4,
    topics: ["attention", "transformers"],
    tags: ["ml", "nlp", "pytorch"],
    prompt:
      "Scaled dot-product attention computes softmax(QKᵀ / √d_k)·V. What goes wrong if you drop the division by √d_k when d_k is large?",
    correct: "The dot products grow with d_k, softmax saturates and gradients become tiny",
    distractors: [
      "The attention weights no longer sum to 1",
      "The output dimension no longer matches V",
      "Attention becomes symmetric, so word order is lost",
    ],
    explanation:
      "With unit-variance components the dot product of two d_k-dimensional vectors has variance d_k. Large logits push softmax towards one-hot outputs where its gradient is nearly zero; dividing by √d_k keeps the variance near 1. Softmax still sums to 1 either way.",
  }),
];

// ───────────────────────────── Statistics & probability ─────────────────────────────

const ST = { category: "statistics" as const };

export const statisticsMcqs: McqQuestion[] = [
  staticMcq({
    ...ST,
    id: "mcq-stats-p-value",
    title: "What a p-value means",
    difficulty: 2,
    topics: ["hypothesis-testing", "p-values"],
    tags: ["statistics", "probability"],
    prompt: "An A/B test reports p = 0.03 for the difference in conversion rate. Which statement is correct?",
    correct: "If there were no real difference, a result at least this extreme would occur about 3% of the time",
    distractors: [
      "There is a 3% probability that there is no real difference",
      "There is a 97% probability that variant B is better",
      "The effect size is 3 percentage points",
    ],
    explanation:
      "A p-value is computed assuming the null hypothesis is true: it is P(data this extreme | no effect), not P(no effect | data). It says nothing directly about the size of the effect.",
  }),
  staticMcq({
    ...ST,
    id: "mcq-stats-peeking",
    title: "Peeking at an A/B test",
    difficulty: 3,
    topics: ["ab-testing", "hypothesis-testing"],
    tags: ["statistics", "data"],
    prompt:
      "A team checks its A/B test every morning and stops as soon as p < 0.05. Compared with fixing the sample size in advance, what happens to the false-positive rate?",
    correct: "It rises well above 5%",
    distractors: ["It stays at exactly 5%", "It falls below 5%", "It depends only on the effect size"],
    explanation:
      "Every look is another chance for random noise to cross the threshold, so repeated peeking with a fixed 0.05 cut-off inflates the overall false-positive rate. Use a fixed horizon or a sequential method that accounts for the looks.",
  }),
  staticMcq({
    ...ST,
    id: "mcq-stats-ci-width",
    title: "Halving a confidence interval",
    difficulty: 2,
    topics: ["confidence-intervals", "sample-size"],
    tags: ["statistics", "math"],
    prompt:
      "A 95% confidence interval for a mean conversion value is ±4 units wide with 2,500 users. Roughly how many users do you need for an interval of ±2 units, all else equal?",
    correct: "10,000",
    distractors: ["5,000", "3,500", "40,000"],
    explanation:
      "The half-width shrinks like 1/√n. Halving it needs √n to double, i.e. four times the sample: 4 × 2,500 = 10,000.",
  }),
  generatedMcq({
    ...ST,
    id: "mcq-stats-bayes-screening",
    title: "Positive test, base rate",
    difficulty: 3,
    topics: ["bayes-theorem", "conditional-probability"],
    tags: ["statistics", "probability", "math"],
    generate: (rng) => {
      const population = 10000;
      const prevalence = pick(rng, [1, 2, 4, 5, 10]); // percent
      const sensitivity = pick(rng, [80, 90, 95]); // percent
      const specificity = pick(rng, [90, 95, 98]); // percent
      const sick = (population * prevalence) / 100;
      const healthy = population - sick;
      const tp = (sick * sensitivity) / 100;
      const fp = (healthy * (100 - specificity)) / 100;
      const pct = (x: number) => `${fmtNum(x, 1)}%`;
      const answer = (100 * tp) / (tp + fp);
      return buildMcq(
        rng,
        `A fraud screen flags ${sensitivity}% of fraudulent accounts and wrongly flags ${100 - specificity}% of legitimate ones. ${prevalence}% of accounts are fraudulent. An account is flagged. What is the probability that it is fraudulent (to one decimal place)?`,
        pct(answer),
        [pct(sensitivity), pct(specificity), pct((100 * tp) / population), pct(100 - answer), pct(prevalence * 2)],
        `Out of ${population} accounts: ${sick} fraudulent, of which ${tp} are flagged; ${healthy} legitimate, of which ${fp} are flagged. P(fraud | flagged) = ${tp} / (${tp} + ${fp}) ≈ ${pct(answer)} — far below the ${sensitivity}% detection rate because legitimate accounts vastly outnumber fraudulent ones.`,
      );
    },
  }),
  generatedMcq({
    ...ST,
    id: "mcq-stats-binomial-variance",
    title: "Variance of a count",
    difficulty: 2,
    topics: ["distributions", "variance"],
    tags: ["statistics", "probability", "math"],
    generate: (rng) => {
      const [pn, pd] = pick(rng, [
        [1, 2],
        [1, 4],
        [1, 5],
        [1, 10],
        [3, 10],
        [2, 5],
      ] as [number, number][]);
      const n = pd * randInt(rng, 2, 30);
      const mean = (n * pn) / pd;
      const variance = fraction(n * pn * (pd - pn), pd * pd);
      return buildMcq(
        rng,
        `Each of ${n} independent users clicks an ad with probability ${pn}/${pd}. What is the variance of the number of clicks?`,
        variance,
        [String(mean), fraction(n * pn * pn, pd * pd), fraction(pn * (pd - pn), pd * pd), fraction(n * (pd - pn), pd), String(n)],
        `The count is Binomial(n = ${n}, p = ${pn}/${pd}), so Var = n·p·(1 − p) = ${n} × ${pn}/${pd} × ${pd - pn}/${pd} = ${variance}. The mean would be n·p = ${mean}.`,
      );
    },
  }),
];
