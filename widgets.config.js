import { defineAsyncComponent } from 'vue';

export default {
  // AI assistant (STAC agent), shown on all pages if `agentUrl` is configured
  'root-end': [
    {
      id: 'AgentChat',
      condition: ({ state }) => Boolean(state.agentUrl)
    }
  ]
};
