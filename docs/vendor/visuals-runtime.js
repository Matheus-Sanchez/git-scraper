/* Runtime visual local. O nome neutro evita bloqueadores que interceptam assets com "chart" no caminho. */
(function (globalScope) {
  function getContext(nodeOrContext) {
    if (!nodeOrContext) return null;
    if (typeof nodeOrContext.getContext === 'function') return nodeOrContext.getContext('2d');
    if (nodeOrContext.canvas && typeof nodeOrContext.clearRect === 'function') return nodeOrContext;
    return null;
  }

  function isFiniteNumber(value) {
    if (value === null || value === undefined || value === '') {
      return false;
    }
    const numericValue = Number(value);
    return Number.isFinite(numericValue);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function collectLineValues(datasets) {
    const values = [];
    datasets.forEach((dataset) => {
      (dataset.data || []).forEach((value) => {
        if (isFiniteNumber(value)) values.push(Number(value));
      });
    });
    return values;
  }

  function roundWithStep(value, step) {
    if (!isFiniteNumber(step) || step === 0) return Number(value);
    const decimals = Math.max(0, Math.ceil(-Math.log10(Math.abs(step))) + 2);
    return Number(Number(value).toFixed(decimals));
  }

  function niceNumber(range, round) {
    if (!isFiniteNumber(range) || range <= 0) return 1;

    const exponent = Math.floor(Math.log10(range));
    const fraction = range / (10 ** exponent);
    let niceFraction = 1;

    if (round) {
      if (fraction < 1.5) niceFraction = 1;
      else if (fraction < 3) niceFraction = 2;
      else if (fraction < 7) niceFraction = 5;
      else niceFraction = 10;
    } else if (fraction <= 1) {
      niceFraction = 1;
    } else if (fraction <= 2) {
      niceFraction = 2;
    } else if (fraction <= 5) {
      niceFraction = 5;
    } else {
      niceFraction = 10;
    }

    return niceFraction * (10 ** exponent);
  }

  function createNiceTicks(min, max, targetCount) {
    const lower = Number(min);
    const upper = Number(max);
    const safeTargetCount = clamp(Math.round(targetCount || 5), 2, 8);

    if (!isFiniteNumber(lower) || !isFiniteNumber(upper)) {
      return [0, 1];
    }

    if (lower === upper) {
      const padding = Math.max(1, Math.abs(lower) * 0.08);
      return [lower - padding, lower, lower + padding];
    }

    const range = niceNumber(upper - lower, false);
    const step = niceNumber(range / (safeTargetCount - 1), true);
    const niceMin = Math.floor(lower / step) * step;
    const niceMax = Math.ceil(upper / step) * step;
    const ticks = [];

    for (let value = niceMin; value <= niceMax + (step * 0.5); value += step) {
      ticks.push(roundWithStep(value, step));
    }

    return ticks;
  }

  function alphaColor(color, alpha) {
    const safeAlpha = clamp(Number(alpha), 0, 1);
    const value = String(color || '').trim();

    if (/^#([\da-f]{3}){1,2}$/i.test(value)) {
      const hex = value.slice(1);
      const normalized = hex.length === 3
        ? hex.split('').map((token) => token + token).join('')
        : hex;
      const numericValue = Number.parseInt(normalized, 16);
      const red = (numericValue >> 16) & 255;
      const green = (numericValue >> 8) & 255;
      const blue = numericValue & 255;
      return `rgba(${red}, ${green}, ${blue}, ${safeAlpha})`;
    }

    const rgbMatch = value.match(/^rgba?\(([^)]+)\)$/i);
    if (rgbMatch) {
      const channels = rgbMatch[1].split(',').map((item) => item.trim()).slice(0, 3);
      if (channels.length === 3) {
        return `rgba(${channels.join(', ')}, ${safeAlpha})`;
      }
    }

    return value;
  }

  function resolveTheme(options) {
    const theme = options?.theme || {};
    return {
      axis: theme.axis || '#61706a',
      badgeBackground: theme.badgeBackground || '#ffffff',
      canvasBackground: theme.canvasBackground || '#fffdfb',
      centerText: theme.centerText || '#1f2937',
      chartAreaBackground: theme.chartAreaBackground || '#fffdfd',
      chartAreaBorder: theme.chartAreaBorder || '#e8ded0',
      emptyText: theme.emptyText || '#5b6b66',
      grid: theme.grid || '#e7ece9',
      hoverLine: theme.hoverLine || '#3f5b54',
      legendText: theme.legendText || '#334155',
      pointFill: theme.pointFill || '#ffffff',
    };
  }

  function formatCurrency(value) {
    return Number(value).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function formatAxisDate(value) {
    const label = String(value || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(label)) return label;

    const parsed = new Date(`${label}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return label;

    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
    }).format(parsed).replace('.', '');
  }

  function createControlPoint(current, previous, next, reverse, smoothing) {
    const prior = previous || current;
    const following = next || current;
    const angle = Math.atan2(following.y - prior.y, following.x - prior.x) + (reverse ? Math.PI : 0);
    const length = Math.hypot(following.x - prior.x, following.y - prior.y) * smoothing;

    return {
      x: current.x + (Math.cos(angle) * length),
      y: current.y + (Math.sin(angle) * length),
    };
  }

  function traceLineSegment(ctx, segment, smoothing) {
    if (!segment.length) return;

    ctx.moveTo(segment[0].x, segment[0].y);
    if (segment.length === 1) return;

    for (let index = 0; index < segment.length - 1; index += 1) {
      const current = segment[index];
      const next = segment[index + 1];

      if (!smoothing) {
        ctx.lineTo(next.x, next.y);
        continue;
      }

      const previous = segment[index - 1];
      const following = segment[index + 2];
      const cp1 = createControlPoint(current, previous, next, false, smoothing);
      const cp2 = createControlPoint(next, current, following, true, smoothing);

      ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, next.x, next.y);
    }
  }

  function resolveScriptable(value, context, fallback) {
    if (typeof value !== 'function') return value ?? fallback;
    try {
      return value(context);
    } catch {
      return fallback;
    }
  }

  function drawPointShape(ctx, point, radius, style) {
    const pointStyle = String(style || 'circle');
    ctx.beginPath();
    if (pointStyle === 'triangle') {
      ctx.moveTo(point.x, point.y - radius);
      ctx.lineTo(point.x + radius, point.y + radius);
      ctx.lineTo(point.x - radius, point.y + radius);
      ctx.closePath();
      return;
    }
    if (pointStyle === 'rectRot') {
      ctx.moveTo(point.x, point.y - radius);
      ctx.lineTo(point.x + radius, point.y);
      ctx.lineTo(point.x, point.y + radius);
      ctx.lineTo(point.x - radius, point.y);
      ctx.closePath();
      return;
    }
    if (pointStyle === 'rectRounded') {
      drawRoundedRect(ctx, point.x - radius, point.y - radius, radius * 2, radius * 2, Math.max(1, radius * 0.35));
      return;
    }
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
  }

  function splitPoints(points, spanGaps) {
    if (spanGaps) {
      return [points.filter(Boolean)];
    }

    const segments = [];
    let currentSegment = [];

    points.forEach((point) => {
      if (!point) {
        if (currentSegment.length) segments.push(currentSegment);
        currentSegment = [];
        return;
      }

      currentSegment.push(point);
    });

    if (currentSegment.length) segments.push(currentSegment);
    return segments;
  }

  function drawRoundedRect(ctx, x, y, width, height, radius) {
    const safeRadius = clamp(radius, 0, Math.min(width, height) / 2);
    ctx.beginPath();
    ctx.moveTo(x + safeRadius, y);
    ctx.arcTo(x + width, y, x + width, y + height, safeRadius);
    ctx.arcTo(x + width, y + height, x, y + height, safeRadius);
    ctx.arcTo(x, y + height, x, y, safeRadius);
    ctx.arcTo(x, y, x + width, y, safeRadius);
    ctx.closePath();
  }

  class TinyChart {
    constructor(nodeOrContext, config) {
      this.ctx = getContext(nodeOrContext);
      if (!this.ctx) throw new Error('Chart: invalid canvas context');

      this.canvas = this.ctx.canvas;
      this.config = config || {};
      this.chartArea = null;
      this.datasetMeta = [];
      this.activeHover = null;
      this.handleCanvasClick = this.handleCanvasClick.bind(this);
      this.canvas.addEventListener('click', this.handleCanvasClick);
      this.draw();
    }

    destroy() {
      this.canvas.removeEventListener('click', this.handleCanvasClick);
      this.chartArea = null;
      this.datasetMeta = [];
      this.activeHover = null;
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    update() {
      this.draw();
    }

    getDatasetMeta(index) {
      return this.datasetMeta[index] || { data: [], hidden: true };
    }

    setActiveHover(activeHover) {
      const nextHover = activeHover ? {
        datasetIndex: activeHover.datasetIndex,
        x: Number(activeHover.x),
        y: Number(activeHover.y),
      } : null;

      const current = this.activeHover;
      const changed = !current !== !nextHover
        || (current && nextHover && (
          current.datasetIndex !== nextHover.datasetIndex
          || current.x !== nextHover.x
          || current.y !== nextHover.y
        ));

      if (!changed) return;
      this.activeHover = nextHover;
      this.draw();
    }

    handleCanvasClick(nativeEvent) {
      const onClick = this.config?.options?.onClick;
      if (typeof onClick !== 'function') return;

      const rect = this.canvas.getBoundingClientRect();
      const pointer = {
        x: nativeEvent.clientX - rect.left,
        y: nativeEvent.clientY - rect.top,
        native: nativeEvent,
      };
      let nearest = null;
      this.datasetMeta.forEach((meta, datasetIndex) => {
        (meta?.data || []).forEach((element, index) => {
          if (!element || !isFiniteNumber(element.x) || !isFiniteNumber(element.y)) return;
          const distance = Math.hypot(Number(element.x) - pointer.x, Number(element.y) - pointer.y);
          if (!nearest || distance < nearest.distance) {
            nearest = { datasetIndex, index, element, distance };
          }
        });
      });
      const elements = nearest && nearest.distance <= 28
        ? [{ datasetIndex: nearest.datasetIndex, index: nearest.index, element: nearest.element }]
        : [];
      onClick(pointer, elements, this);
    }

    prepareSurface() {
      const bounds = this.canvas.getBoundingClientRect();
      const cssWidth = Math.max(10, Math.round(bounds.width || this.canvas.clientWidth || this.canvas.width || 300));
      const cssHeight = Math.max(10, Math.round(bounds.height || this.canvas.clientHeight || this.canvas.height || 150));
      const pixelRatio = clamp(globalScope.devicePixelRatio || 1, 1, 2);
      const internalWidth = Math.round(cssWidth * pixelRatio);
      const internalHeight = Math.round(cssHeight * pixelRatio);

      if (this.canvas.width !== internalWidth) this.canvas.width = internalWidth;
      if (this.canvas.height !== internalHeight) this.canvas.height = internalHeight;

      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      return {
        width: cssWidth,
        height: cssHeight,
      };
    }

    draw() {
      const type = this.config.type || 'line';
      if (type === 'pie' || type === 'doughnut') {
        this.drawPie();
        return;
      }

      if (type === 'bar') {
        this.drawBar();
        return;
      }

      this.drawLine();
    }

    drawLine() {
      const data = this.config.data || {};
      const options = this.config.options || {};
      const theme = resolveTheme(options);
      const labels = Array.isArray(data.labels) ? data.labels : [];
      const datasets = Array.isArray(data.datasets) ? data.datasets : [];
      const { width, height } = this.prepareSurface();
      const ctx = this.ctx;

      ctx.fillStyle = theme.canvasBackground;
      ctx.fillRect(0, 0, width, height);

      const allValues = collectLineValues(datasets);
      const yScale = options.scales?.y || {};
      const xScale = options.scales?.x || {};
      const beginAtZero = Boolean(yScale.beginAtZero);
      const maxTicksLimit = clamp(Number(yScale.ticks?.maxTicksLimit || 5), 3, 7);
      const xTickLimit = clamp(Number(xScale.ticks?.maxTicksLimit || 6), 3, 8);
      const yTickFormatter = typeof yScale.ticks?.callback === 'function'
        ? (value) => yScale.ticks.callback(value)
        : (value) => formatCurrency(value);
      const xTickFormatter = typeof xScale.ticks?.callback === 'function'
        ? (value) => xScale.ticks.callback(value)
        : (value) => formatAxisDate(value);

      if (allValues.length === 0) {
        ctx.fillStyle = theme.emptyText;
        ctx.font = '13px Segoe UI, sans-serif';
        ctx.fillText('Sem dados para o periodo selecionado.', 22, 30);
        this.chartArea = null;
        this.datasetMeta = [];
        return;
      }

      let min = Math.min(...allValues);
      let max = Math.max(...allValues);

      if (min === max) {
        const padding = Math.max(0.0001, Math.abs(min) * 0.08);
        min -= padding;
        max += padding;
      } else {
        const padding = (max - min) * 0.1;
        min -= padding;
        max += padding;
      }

      if (beginAtZero && min > 0) min = 0;
      if (allValues.every((value) => Number(value) >= 0) && min < 0) min = 0;

      const yTicks = createNiceTicks(min, max, maxTicksLimit);
      const domainMin = yTicks[0];
      const domainMax = yTicks[yTicks.length - 1];
      const domainSpan = domainMax - domainMin || 1;

      const pad = {
        top: 18,
        right: datasets.length === 1 && datasets[0].showLatestPrice ? 98 : 16,
        bottom: 42,
        left: 78,
      };
      const chartWidth = Math.max(10, width - pad.left - pad.right);
      const chartHeight = Math.max(10, height - pad.top - pad.bottom);

      this.chartArea = {
        left: pad.left,
        top: pad.top,
        right: pad.left + chartWidth,
        bottom: pad.top + chartHeight,
      };

      drawRoundedRect(ctx, this.chartArea.left, this.chartArea.top, chartWidth, chartHeight, 16);
      ctx.fillStyle = theme.chartAreaBackground;
      ctx.fill();
      ctx.strokeStyle = theme.chartAreaBorder;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 6]);
      ctx.font = '12px Segoe UI, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = theme.axis;

      yTicks.forEach((tickValue) => {
        const ratio = 1 - ((tickValue - domainMin) / domainSpan);
        const y = this.chartArea.top + (ratio * chartHeight);

        ctx.beginPath();
        ctx.moveTo(this.chartArea.left, y);
        ctx.lineTo(this.chartArea.right, y);
        ctx.stroke();

        ctx.fillText(String(yTickFormatter(tickValue)), this.chartArea.left - 12, y);
      });

      ctx.setLineDash([]);
      ctx.strokeStyle = theme.chartAreaBorder;
      ctx.beginPath();
      ctx.moveTo(this.chartArea.left, this.chartArea.bottom);
      ctx.lineTo(this.chartArea.right, this.chartArea.bottom);
      ctx.stroke();

      const stepX = labels.length > 1 ? chartWidth / (labels.length - 1) : 0;
      // Distribute ticks evenly and reserve room for the two end dates.
      const count = Math.min(labels.length, xTickLimit, Math.max(1, Math.floor(chartWidth / 68)));
      const xLabelIndices = Array.from({ length: count }, (_, i) => count === 1
        ? labels.length - 1 : Math.round(i * (labels.length - 1) / (count - 1)));

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = theme.axis;

      xLabelIndices.forEach((index) => {
        const x = labels.length <= 1
          ? this.chartArea.left + (chartWidth / 2)
          : this.chartArea.left + (index * stepX);
        const label = xTickFormatter(labels[index], index);
        ctx.fillText(String(label), clamp(x, this.chartArea.left + 24, this.chartArea.right - 24), this.chartArea.bottom + 12);
      });

      const activeDatasetIndex = this.activeHover?.datasetIndex;
      const sortedDatasetEntries = datasets
        .map((dataset, datasetIndex) => ({ dataset, datasetIndex }))
        .sort((left, right) => {
          if (left.datasetIndex === activeDatasetIndex) return 1;
          if (right.datasetIndex === activeDatasetIndex) return -1;
          return left.datasetIndex - right.datasetIndex;
        });

      this.datasetMeta = datasets.map((dataset) => ({
        hidden: Boolean(dataset.hidden),
        label: dataset.label,
        data: Array.isArray(dataset.data) ? dataset.data.map(() => null) : [],
      }));

      sortedDatasetEntries.forEach(({ dataset, datasetIndex }) => {
        const values = Array.isArray(dataset.data) ? dataset.data : [];
        const lineColor = dataset.borderColor || '#0f7a62';
        const isActive = activeDatasetIndex === datasetIndex;
        const deEmphasize = activeDatasetIndex !== null && activeDatasetIndex !== undefined && !isActive;
        const lineOpacity = clamp(Number(dataset.lineOpacity ?? (deEmphasize ? 0.28 : 0.94)), 0.1, 1);
        const strokeWidth = Number(dataset.borderWidth || 2.5) + (isActive ? 0.9 : 0);
        const smoothing = clamp(Number(dataset.tension ?? 0.2), 0, 0.45) * 0.28;
        const points = values.map((rawValue, index) => {
          if (!isFiniteNumber(rawValue)) return null;
          const numericValue = Number(rawValue);
          const x = labels.length <= 1
            ? this.chartArea.left + (chartWidth / 2)
            : this.chartArea.left + (index * stepX);
          const y = this.chartArea.top + (1 - ((numericValue - domainMin) / domainSpan)) * chartHeight;

          return { x, y, value: numericValue, index };
        });
        const segments = splitPoints(points, Boolean(dataset.spanGaps))
          .filter((segment) => segment.length > 0);

        this.datasetMeta[datasetIndex] = {
          hidden: Boolean(dataset.hidden),
          label: dataset.label,
          data: points,
        };

        if (segments.length && Number(dataset.fillOpacity || 0) > 0) {
          const fillOpacity = deEmphasize ? Number(dataset.fillOpacity || 0) * 0.5 : Number(dataset.fillOpacity || 0);

          segments.forEach((segment) => {
            if (segment.length < 2) return;

            const gradient = ctx.createLinearGradient(0, this.chartArea.top, 0, this.chartArea.bottom);
            gradient.addColorStop(0, alphaColor(lineColor, clamp(fillOpacity, 0.02, 0.28)));
            gradient.addColorStop(1, alphaColor(lineColor, 0));

            ctx.beginPath();
            traceLineSegment(ctx, segment, smoothing);
            ctx.lineTo(segment[segment.length - 1].x, this.chartArea.bottom);
            ctx.lineTo(segment[0].x, this.chartArea.bottom);
            ctx.closePath();
            ctx.fillStyle = gradient;
            ctx.fill();
          });
        }

        ctx.strokeStyle = alphaColor(lineColor, lineOpacity);
        ctx.lineWidth = strokeWidth;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        segments.forEach((segment) => {
          if (!segment.length) return;
          const borderDash = dataset.segment?.borderDash;
          if (typeof borderDash === 'function' && segment.length > 1) {
            for (let index = 1; index < segment.length; index += 1) {
              const previous = segment[index - 1];
              const current = segment[index];
              const dash = resolveScriptable(borderDash, {
                p0DataIndex: previous.index,
                p1DataIndex: current.index,
                datasetIndex,
              }, []);
              ctx.setLineDash(Array.isArray(dash) ? dash : []);
              ctx.beginPath();
              ctx.moveTo(previous.x, previous.y);
              ctx.lineTo(current.x, current.y);
              ctx.stroke();
            }
            ctx.setLineDash([]);
            return;
          }

          ctx.beginPath();
          traceLineSegment(ctx, segment, smoothing);
          ctx.stroke();
        });

        points.forEach((point) => {
          if (!point) return;
          const context = { dataIndex: point.index, datasetIndex, raw: values[point.index] };
          const pointRadius = Number(resolveScriptable(dataset.pointRadius, context, 0));
          if (!isFiniteNumber(pointRadius) || pointRadius <= 0) return;
          const pointStyle = resolveScriptable(dataset.pointStyle, context, 'circle');
          const fillColor = resolveScriptable(dataset.pointBackgroundColor, context, dataset.backgroundColor || lineColor);
          const borderColor = resolveScriptable(dataset.pointBorderColor, context, lineColor);
          drawPointShape(ctx, point, pointRadius, pointStyle);
          ctx.fillStyle = alphaColor(fillColor, deEmphasize ? 0.35 : 1);
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = alphaColor(borderColor, deEmphasize ? 0.45 : 1);
          ctx.stroke();
        });

        if (dataset.highlightLastPoint !== false) {
          const lastPoint = [...points].reverse().find(Boolean);
          if (lastPoint) {
            const outerRadius = Number(dataset.lastPointRadius || 4.8) + (isActive ? 1 : 0);

            ctx.beginPath();
            ctx.arc(lastPoint.x, lastPoint.y, outerRadius + 2.6, 0, Math.PI * 2);
            ctx.fillStyle = alphaColor(lineColor, deEmphasize ? 0.12 : 0.18);
            ctx.fill();

            ctx.beginPath();
            ctx.arc(lastPoint.x, lastPoint.y, outerRadius, 0, Math.PI * 2);
            ctx.fillStyle = theme.badgeBackground;
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = alphaColor(lineColor, deEmphasize ? 0.45 : 1);
            ctx.stroke();
          }
        }

        if (dataset.showLatestPrice && datasets.length === 1) {
          const lastPoint = [...points].reverse().find(Boolean);
          if (lastPoint) {
            const badgeText = formatCurrency(lastPoint.value);
            ctx.font = '600 11px Segoe UI, sans-serif';
            const badgeWidth = ctx.measureText(badgeText).width + 18;
            const badgeHeight = 24;
            const badgeX = width - badgeWidth - 12;
            const badgeY = clamp(lastPoint.y - (badgeHeight / 2), this.chartArea.top + 4, this.chartArea.bottom - badgeHeight - 4);

            ctx.beginPath();
            ctx.moveTo(lastPoint.x + 8, lastPoint.y);
            ctx.lineTo(badgeX - 6, lastPoint.y);
            ctx.strokeStyle = alphaColor(lineColor, 0.28);
            ctx.lineWidth = 1.5;
            ctx.stroke();

            drawRoundedRect(ctx, badgeX, badgeY, badgeWidth, badgeHeight, 12);
            ctx.fillStyle = theme.badgeBackground;
            ctx.fill();
            ctx.strokeStyle = alphaColor(lineColor, 0.32);
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.fillStyle = lineColor;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(badgeText, badgeX + (badgeWidth / 2), badgeY + (badgeHeight / 2) + 0.5);
          }
        }
      });

      if (this.activeHover && this.chartArea) {
        const hoverX = clamp(Number(this.activeHover.x), this.chartArea.left, this.chartArea.right);
        const hoverY = clamp(Number(this.activeHover.y), this.chartArea.top, this.chartArea.bottom);
        const hoverColor = datasets[this.activeHover.datasetIndex]?.borderColor || '#0f7a62';

        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(hoverX, this.chartArea.top);
        ctx.lineTo(hoverX, this.chartArea.bottom);
        ctx.strokeStyle = alphaColor(theme.hoverLine, 0.32);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(hoverX, hoverY, 5.2, 0, Math.PI * 2);
        ctx.fillStyle = theme.pointFill;
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = hoverColor;
        ctx.stroke();
      }
    }

    drawBar() {
      const data = this.config.data || {};
      const options = this.config.options || {};
      const theme = resolveTheme(options);
      const labels = Array.isArray(data.labels) ? data.labels : [];
      const datasets = Array.isArray(data.datasets) ? data.datasets : [];
      const horizontal = options.indexAxis === 'y';
      const stacked = Boolean(horizontal ? options.scales?.x?.stacked : options.scales?.y?.stacked);
      const { width, height } = this.prepareSurface();
      const ctx = this.ctx;

      ctx.fillStyle = theme.canvasBackground;
      ctx.fillRect(0, 0, width, height);

      const values = datasets.map((dataset) => (Array.isArray(dataset.data) ? dataset.data : [])
        .map((value) => (isFiniteNumber(value) ? Math.max(0, Number(value)) : 0)));
      const labelCount = labels.length;
      if (!labelCount || datasets.length === 0) {
        ctx.fillStyle = theme.emptyText;
        ctx.font = '14px Segoe UI, sans-serif';
        ctx.fillText('Sem dados para o grafico.', 22, 30);
        this.chartArea = null;
        this.datasetMeta = [];
        return;
      }

      const maxValue = labels.reduce((max, label, labelIndex) => {
        const labelValues = values.map((datasetValues) => datasetValues[labelIndex] || 0);
        const localMax = stacked
          ? labelValues.reduce((sum, value) => sum + value, 0)
          : Math.max(...labelValues, 0);
        return Math.max(max, localMax);
      }, 0);
      const ticks = createNiceTicks(0, Math.max(maxValue, 1), 5);
      const domainMax = Math.max(...ticks, 1);

      const pad = horizontal
        ? { top: 18, right: 28, bottom: 38, left: 86 }
        : { top: 18, right: 24, bottom: 46, left: 58 };
      const chartWidth = Math.max(20, width - pad.left - pad.right);
      const chartHeight = Math.max(20, height - pad.top - pad.bottom);
      this.chartArea = {
        left: pad.left,
        top: pad.top,
        right: pad.left + chartWidth,
        bottom: pad.top + chartHeight,
      };

      this.datasetMeta = datasets.map((dataset) => ({
        hidden: Boolean(dataset.hidden),
        label: dataset.label,
        data: Array.from({ length: labelCount }, () => null),
      }));

      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = 1;
      ctx.fillStyle = theme.axis;
      ctx.font = '12px Segoe UI, sans-serif';

      if (horizontal) {
        ticks.forEach((tick) => {
          const x = this.chartArea.left + (Number(tick) / domainMax) * chartWidth;
          ctx.beginPath();
          ctx.moveTo(x, this.chartArea.top);
          ctx.lineTo(x, this.chartArea.bottom);
          ctx.stroke();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(String(tick), x, this.chartArea.bottom + 10);
        });

        const band = chartHeight / labelCount;
        const barGroupHeight = Math.min(32, Math.max(14, band * 0.58));
        labels.forEach((label, labelIndex) => {
          const yCenter = this.chartArea.top + band * labelIndex + band / 2;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = theme.axis;
          ctx.fillText(String(label), this.chartArea.left - 10, yCenter);

          if (stacked) {
            let currentX = this.chartArea.left;
            datasets.forEach((dataset, datasetIndex) => {
              const value = values[datasetIndex][labelIndex] || 0;
              if (value <= 0) return;
              const barWidth = (value / domainMax) * chartWidth;
              const barY = yCenter - barGroupHeight / 2;
              drawRoundedRect(ctx, currentX, barY, Math.max(barWidth, 1), barGroupHeight, Number(dataset.borderRadius || 5));
              ctx.fillStyle = dataset.backgroundColor || dataset.borderColor || '#0f7a62';
              ctx.fill();
              this.datasetMeta[datasetIndex].data[labelIndex] = {
                x: currentX + barWidth,
                y: yCenter,
                value,
                index: labelIndex,
              };
              currentX += barWidth;
            });
            return;
          }

          const perDatasetHeight = Math.max(7, barGroupHeight / Math.max(datasets.length, 1));
          datasets.forEach((dataset, datasetIndex) => {
            const value = values[datasetIndex][labelIndex] || 0;
            const barWidth = (value / domainMax) * chartWidth;
            const barY = yCenter - barGroupHeight / 2 + datasetIndex * perDatasetHeight;
            drawRoundedRect(ctx, this.chartArea.left, barY, Math.max(barWidth, 1), perDatasetHeight - 2, Number(dataset.borderRadius || 5));
            ctx.fillStyle = dataset.backgroundColor || dataset.borderColor || '#0f7a62';
            ctx.fill();
            this.datasetMeta[datasetIndex].data[labelIndex] = {
              x: this.chartArea.left + barWidth,
              y: barY + perDatasetHeight / 2,
              value,
              index: labelIndex,
            };
          });
        });
        return;
      }

      ticks.forEach((tick) => {
        const y = this.chartArea.bottom - (Number(tick) / domainMax) * chartHeight;
        ctx.beginPath();
        ctx.moveTo(this.chartArea.left, y);
        ctx.lineTo(this.chartArea.right, y);
        ctx.stroke();
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = theme.axis;
        ctx.fillText(String(tick), this.chartArea.left - 10, y);
      });

      const band = chartWidth / labelCount;
      const groupWidth = Math.min(68, Math.max(28, band * 0.58));
      labels.forEach((label, labelIndex) => {
        const xCenter = this.chartArea.left + band * labelIndex + band / 2;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = theme.axis;
        ctx.fillText(String(label), xCenter, this.chartArea.bottom + 12);

        if (stacked) {
          let currentY = this.chartArea.bottom;
          datasets.forEach((dataset, datasetIndex) => {
            const value = values[datasetIndex][labelIndex] || 0;
            if (value <= 0) return;
            const barHeight = (value / domainMax) * chartHeight;
            const barX = xCenter - groupWidth / 2;
            currentY -= barHeight;
            drawRoundedRect(ctx, barX, currentY, groupWidth, Math.max(barHeight, 1), Number(dataset.borderRadius || 5));
            ctx.fillStyle = dataset.backgroundColor || dataset.borderColor || '#0f7a62';
            ctx.fill();
            this.datasetMeta[datasetIndex].data[labelIndex] = {
              x: xCenter,
              y: currentY,
              value,
              index: labelIndex,
            };
          });
          return;
        }

        const barWidth = Math.max(8, groupWidth / Math.max(datasets.length, 1) - 3);
        const startX = xCenter - ((barWidth + 3) * datasets.length - 3) / 2;
        datasets.forEach((dataset, datasetIndex) => {
          const value = values[datasetIndex][labelIndex] || 0;
          const barHeight = (value / domainMax) * chartHeight;
          const barX = startX + datasetIndex * (barWidth + 3);
          const barY = this.chartArea.bottom - barHeight;
          drawRoundedRect(ctx, barX, barY, barWidth, Math.max(barHeight, 1), Number(dataset.borderRadius || 5));
          ctx.fillStyle = dataset.backgroundColor || dataset.borderColor || '#0f7a62';
          ctx.fill();
          this.datasetMeta[datasetIndex].data[labelIndex] = {
            x: barX + barWidth / 2,
            y: barY,
            value,
            index: labelIndex,
          };
        });
      });
    }

    drawPie() {
      const data = this.config.data || {};
      const options = this.config.options || {};
      const theme = resolveTheme(options);
      const type = this.config.type || 'pie';
      const labels = Array.isArray(data.labels) ? data.labels : [];
      const datasets = Array.isArray(data.datasets) ? data.datasets : [];
      const primary = datasets[0] || { data: [] };
      const values = (primary.data || []).map((value) => Number(value));
      const displayValues = Array.isArray(primary.displayValues) ? primary.displayValues : null;
      const colors = Array.isArray(primary.backgroundColor) ? primary.backgroundColor : [];
      const { width, height } = this.prepareSurface();
      const ctx = this.ctx;

      ctx.fillStyle = theme.canvasBackground;
      ctx.fillRect(0, 0, width, height);

      const validValues = values.map((value) => (Number.isFinite(value) && value > 0 ? value : 0));
      const total = validValues.reduce((sum, value) => sum + value, 0);
      if (total <= 0) {
        ctx.fillStyle = theme.emptyText;
        ctx.font = '14px Segoe UI, sans-serif';
        ctx.fillText('Sem dados de categoria.', 22, 30);
        return;
      }

      const centerX = width * 0.34;
      const centerY = height * 0.52;
      const radius = Math.min(width, height) * 0.3;
      const rawCutout = options.cutout;
      const cutoutRatio = type === 'doughnut'
        ? (typeof rawCutout === 'string' && rawCutout.endsWith('%')
          ? Number.parseFloat(rawCutout) / 100
          : Number(rawCutout || 0.58))
        : 0;
      const innerRadius = radius * clamp(cutoutRatio, 0, 0.82);
      let start = -Math.PI / 2;

      validValues.forEach((value, index) => {
        if (value <= 0) return;

        const ratio = value / total;
        const end = start + ratio * Math.PI * 2;
        ctx.beginPath();
        if (innerRadius > 0) {
          ctx.arc(centerX, centerY, radius, start, end);
          ctx.arc(centerX, centerY, innerRadius, end, start, true);
        } else {
          ctx.moveTo(centerX, centerY);
          ctx.arc(centerX, centerY, radius, start, end);
        }
        ctx.closePath();
        ctx.fillStyle = colors[index] || '#0f7a62';
        ctx.fill();
        if (primary.borderColor && Number(primary.borderWidth || 0) > 0) {
          ctx.strokeStyle = primary.borderColor;
          ctx.lineWidth = Number(primary.borderWidth || 0);
          ctx.stroke();
        }
        start = end;
      });

      ctx.fillStyle = theme.centerText;
      ctx.font = '13px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(options.centerText || `Total: ${total}`, centerX, centerY);

      ctx.font = '12px Segoe UI, sans-serif';
      ctx.textAlign = 'left';
      labels.forEach((label, index) => {
        const y = 28 + index * 20;
        ctx.fillStyle = colors[index] || '#0f7a62';
        ctx.fillRect(width * 0.62, y - 8, 10, 10);
        ctx.fillStyle = theme.legendText;
        ctx.fillText(`${label} (${displayValues ? displayValues[index] : (validValues[index] || 0)})`, width * 0.62 + 16, y);
      });
    }
  }

  globalScope.Chart = TinyChart;
})(typeof window !== 'undefined' ? window : globalThis);
