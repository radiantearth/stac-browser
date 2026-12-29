// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest';
import { h } from 'vue';
import { mount } from '@vue/test-utils';
import { createStore } from 'vuex';
import FormModal from '../../src/components/FormModal.vue';

// The modals (e.g. the login dialog) ask before discarding entered values

const ModalStub = {
  name: 'BModalStub',
  emits: ['hide'],
  setup(props, { slots }) {
    return () => h('div', slots.default?.());
  }
};

const ConfirmStub = {
  name: 'ConfirmStub',
  props: { modelValue: Boolean },
  emits: ['confirm', 'update:modelValue'],
  setup: () => () => null
};

function mountModal() {
  const wrapper = mount(FormModal, {
    props: { modelValue: true },
    slots: { default: () => h('input', { type: 'password' }) },
    global: { mocks: { $t: key => key }, stubs: { BModal: ModalStub, ConfirmModal: ConfirmStub } },
    attachTo: document.body
  });
  const field = wrapper.find('input');
  const confirm = () => wrapper.findComponent(ConfirmStub);
  // Hides the modal like bootstrap-vue-next does and returns whether hiding was prevented
  const hide = trigger => {
    const event = { trigger, preventDefault: vi.fn() };
    wrapper.findComponent(ModalStub).vm.$emit('hide', event);
    return event.preventDefault.mock.calls.length > 0;
  };
  return { wrapper, field, confirm, hide };
}

async function enter(field, value) {
  await field.trigger('focusin');
  await field.setValue(value);
}

test('closes without asking if nothing was entered', async () => {
  const { field, confirm, hide } = mountModal();
  await field.trigger('focusin');
  expect(hide('backdrop')).toBe(false);
  expect(hide('esc')).toBe(false);
  expect(confirm().props('modelValue')).toBe(false);
});

test('asks before discarding entered values on Escape or a click outside', async () => {
  const { wrapper, field, confirm, hide } = mountModal();
  await enter(field, 'typed');

  expect(hide('backdrop')).toBe(true);
  await wrapper.vm.$nextTick();
  expect(confirm().props('modelValue')).toBe(true);
  // Stay
  await confirm().vm.$emit('update:modelValue', false);
  expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  expect(field.element.value).toBe('typed');

  expect(hide('esc')).toBe(true);
  // Leave
  await confirm().vm.$emit('confirm');
  expect(wrapper.emitted('update:modelValue')).toEqual([[false]]);
});

test('closes without asking if the entered values were removed again', async () => {
  const { field, hide } = mountModal();
  await enter(field, 'typed');
  await field.setValue('');
  expect(hide('esc')).toBe(false);
});

test('the X closes without asking, also with entered values', async () => {
  const { field, hide } = mountModal();
  await enter(field, 'typed');
  expect(hide('close')).toBe(false);
});

test('the login form for HTTP Basic submits user and password', async () => {
  const { default: Basic } = await import('../../src/components/auth/Basic.vue');
  const FormModalStub = { name: 'FormModalStub', setup: (props, { slots }) => () => h('div', slots.default?.()) };
  const store = createStore({ modules: { auth: { namespaced: true, getters: { isLoggedIn: () => false } } } });
  const wrapper = mount(Basic, {
    global: {
      plugins: [store],
      mocks: { $t: key => key },
      stubs: { FormModal: FormModalStub, Description: true }
    }
  });
  await wrapper.find('#basicUser').setValue(' jane ');
  await wrapper.find('#basicPassword').setValue('doe');
  await wrapper.find('form').trigger('submit');
  expect(wrapper.emitted('submit')).toEqual([['jane:doe']]);
});
