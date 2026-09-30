import type { CodingProblem } from "@/lib/types";
import majorityLabel from "./majority-label";
import bestSingleTrade from "./best-single-trade";
import balancedBrackets from "./balanced-brackets";
import runLengthCompression from "./run-length-compression";
import sensorWindowAlerts from "./sensor-window-alerts";
import mergeUserSessions from "./merge-user-sessions";
import featureFlagRollout from "./feature-flag-rollout";
import sqlGroupBy from "./sql-group-by";
import serverClusters from "./server-clusters";
import apiRateLimiter from "./api-rate-limiter";
import lruCache from "./lru-cache";
import topKEndpoints from "./top-k-endpoints";
import buildOrder from "./build-order";
import orgChartDiameter from "./org-chart-diameter";
import nextHigherLoad from "./next-higher-load";
import netFlowPeriods from "./net-flow-periods";
import deliveryRoute from "./delivery-route";
import streamingMedian from "./streaming-median";
import editDistance from "./edit-distance";
import shortestIncidentWindow from "./shortest-incident-window";
import batchCapacity from "./batch-capacity";
import creditBundles from "./credit-bundles";
import rankingDisagreement from "./ranking-disagreement";
import permissionMasks from "./permission-masks";
import classifierMetrics from "./classifier-metrics";
import gridKmeans from "./grid-kmeans";

/** Ordered by difficulty (1 → 5). */
export const codingProblems: CodingProblem[] = [
  // 1
  majorityLabel,
  bestSingleTrade,
  balancedBrackets,
  runLengthCompression,
  // 2
  sensorWindowAlerts,
  mergeUserSessions,
  featureFlagRollout,
  sqlGroupBy,
  serverClusters,
  classifierMetrics,
  // 3
  apiRateLimiter,
  lruCache,
  topKEndpoints,
  buildOrder,
  orgChartDiameter,
  nextHigherLoad,
  netFlowPeriods,
  gridKmeans,
  // 4
  deliveryRoute,
  streamingMedian,
  editDistance,
  shortestIncidentWindow,
  batchCapacity,
  creditBundles,
  // 5
  rankingDisagreement,
  permissionMasks,
];
