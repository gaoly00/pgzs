import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RegisterForm } from './register-form';

describe('RegisterForm institution suggestions', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses a bounded custom list that appears only after typing', () => {
    const { container } = render(<RegisterForm onSuccess={vi.fn()} />);
    const input = screen.getByLabelText('机构全称');

    expect(input).not.toHaveAttribute('list');
    expect(container.querySelector('datalist')).toBeNull();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: '京城捷信' } });

    expect(screen.getByRole('listbox')).toBeInTheDocument();
    const suggestion = screen.getByRole('option', {
      name: '北京京城捷信房地产评估有限公司',
    });
    fireEvent.click(suggestion);
    expect(input).toHaveValue('北京京城捷信房地产评估有限公司');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('requires a real-name display name and submits it separately from the login account', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    });
    const onSuccess = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<RegisterForm onSuccess={onSuccess} />);

    expect(screen.getByText('建议使用真实姓名，便于同事在审核流程中识别你')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('机构全称'), {
      target: { value: '北京京城捷信房地产评估有限公司' },
    });
    fireEvent.change(screen.getByLabelText('姓名'), { target: { value: ' 张·三 ' } });
    fireEvent.change(screen.getByLabelText('账号'), { target: { value: 'zhangsan01' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'secret123' } });
    fireEvent.change(screen.getByLabelText('确认密码'), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: '立即注册' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, request] = fetchMock.mock.calls[0];
    expect(JSON.parse(request.body)).toEqual({
      institutionName: '北京京城捷信房地产评估有限公司',
      displayName: '张·三',
      username: 'zhangsan01',
      password: 'secret123',
    });
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  it('does not submit an invalid display name', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<RegisterForm onSuccess={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('姓名'), { target: { value: '张@' } });
    fireEvent.click(screen.getByRole('button', { name: '立即注册' }));

    expect(screen.getByText('姓名仅允许中文、英文字母、数字、空格、间隔点和连字符')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
