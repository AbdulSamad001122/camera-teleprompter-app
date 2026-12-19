import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { cameraConstraints } from '../components/CameraStage';
import { SHEET_DISMISS_DISTANCE, Sheet } from '../components/Sheet';

function touch(pageY: number, timestamp: number, pageX = 100) {
  return { nativeEvent: { pageX, pageY, timestamp } };
}

// jest.mock is hoisted above the imports by babel-jest.
jest.mock('react-native-vision-camera', () => ({ Camera: () => null }));

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderSheet(onClose = jest.fn(), swipeFromBody = true) {
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <Sheet visible title="Script" onClose={onClose} swipeFromBody={swipeFromBody} testID="sheet">
        <Text>Body</Text>
      </Sheet>
    </SafeAreaProvider>,
  );
  return onClose;
}

describe('Sheet swipe to close', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('closes when the handle is dragged down far enough', async () => {
    const onClose = await renderSheet();
    const handle = screen.getByTestId('sheet');

    await fireEvent(handle, 'touchStart', touch(100, 0));
    expect(handle.props.onMoveShouldSetResponder(touch(140, 200))).toBe(true);
    await fireEvent(handle, 'responderMove', touch(100 + SHEET_DISMISS_DISTANCE + 20, 900));
    await fireEvent(handle, 'responderRelease', touch(100 + SHEET_DISMISS_DISTANCE + 20, 950));
    jest.runAllTimers();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open after a short, slow drag', async () => {
    const onClose = await renderSheet();
    const handle = screen.getByTestId('sheet');

    await fireEvent(handle, 'touchStart', touch(100, 0));
    await fireEvent(handle, 'responderMove', touch(130, 500));
    await fireEvent(handle, 'responderRelease', touch(130, 600));
    jest.runAllTimers();

    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores upward and sideways drags', async () => {
    await renderSheet();
    const handle = screen.getByTestId('sheet');

    await fireEvent(handle, 'touchStart', touch(100, 0));
    expect(handle.props.onMoveShouldSetResponder(touch(60, 100))).toBe(false);
    expect(handle.props.onMoveShouldSetResponder(touch(110, 100, 180))).toBe(false);
  });

  it('closes from the handle only when swiping the body is turned off', async () => {
    await renderSheet(jest.fn(), false);
    const sheet = screen.getByTestId('sheet');
    // Sheet top at 400; grab bar + title are 70 tall.
    await fireEvent(sheet, 'layout', {
      nativeEvent: { layout: { x: 0, y: 400, width: 390, height: 440 } },
    });
    await fireEvent(screen.getByTestId('sheet-handle'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 70 } },
    });

    await fireEvent(sheet, 'touchStart', touch(600, 0));
    expect(sheet.props.onMoveShouldSetResponder(touch(700, 100))).toBe(false);

    await fireEvent(sheet, 'touchStart', touch(430, 0));
    expect(sheet.props.onMoveShouldSetResponder(touch(530, 100))).toBe(true);
  });

  it('keeps the close button working', async () => {
    const onClose = await renderSheet();
    await fireEvent.press(screen.getByTestId('sheet-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('cameraConstraints', () => {
  it('leaves the frame rate open at 30 fps so exposure can adapt to dim light', () => {
    expect(cameraConstraints(30)).toEqual([{ binned: true }]);
  });

  it('still requests 60 fps explicitly, ahead of the low-noise mode', () => {
    expect(cameraConstraints(60)).toEqual([{ fps: 60 }, { binned: true }]);
  });

  it('skips the binned mode for 4K so resolution is not lost', () => {
    expect(cameraConstraints(30, false)).toEqual([]);
  });
});
