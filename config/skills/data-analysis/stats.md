# 통계·예측·군집 (data-analysis 스킬의 부록)

라이브러리: scipy(검정), statsmodels(회귀·시계열), scikit-learn(군집·이상치·영향 요인). 모두 mc-python 에 들어 있다.

**결과를 말할 때 지킬 것**
- 쓴 방법 이름, 표본 수(n), 핵심 숫자(p값·계수·오차)를 함께 적는다.
- p값은 "0.05 보다 작으면 차이가 우연이라 보기 어렵다" 정도로 쉽게 풀어 쓴다. "증명했다" 고 하지 않는다.
- 상관·회귀는 원인을 뜻하지 않는다고 한 줄 덧붙인다.
- 예측은 범위(구간)와 함께, 쓴 기간과 가정(추세·계절이 이어진다)을 적는다. 자료가 2주기(계절이 있으면 2년) 미만이면 그렇다고 말하고 단순한 방법만 쓴다.

## 무엇을 쓸까
| 질문 | 방법 |
|---|---|
| 두 집단 평균이 다른가 (A팀 vs B팀) | `scipy.stats.ttest_ind(a, b, equal_var=False)` · 정규분포가 아니거나 n<30: `mannwhitneyu` |
| 세 집단 이상 평균이 다른가 | `scipy.stats.f_oneway(*groups)` · 비모수: `kruskal` |
| 같은 대상의 전후 비교 | `scipy.stats.ttest_rel(전, 후)` · 비모수: `wilcoxon` |
| 두 범주가 관련 있나 (성별 × 선호) | `scipy.stats.chi2_contingency(pd.crosstab(df.a, df.b))` |
| 두 숫자가 같이 움직이나 | `scipy.stats.pearsonr(x, y)` · 순위: `spearmanr` |
| 여러 요인이 결과에 얼마나 영향 | statsmodels OLS 회귀 (아래) |
| 다음 달·분기 예측 | statsmodels 지수평활(Holt-Winters) (아래) |
| 비슷한 고객·지점 묶기 | scikit-learn KMeans (아래) |
| 이상한 거래·값 찾기 | scikit-learn IsolationForest, 또는 사분위 범위(IQR) |
| 무엇이 매출에 가장 큰 영향 | scikit-learn RandomForest 중요도 + 회귀 계수 (아래) |

## 검정 (예)
```python
from scipy import stats
a = df.loc[df["팀"] == "A", "실적"].dropna()
b = df.loc[df["팀"] == "B", "실적"].dropna()
t = stats.ttest_ind(a, b, equal_var=False)
print(f"A 평균 {a.mean():,.1f} (n={len(a)}), B 평균 {b.mean():,.1f} (n={len(b)}), p={t.pvalue:.4f}")
```

## 회귀 (요인별 영향)
```python
import statsmodels.formula.api as smf
model = smf.ols("매출 ~ 광고비 + 방문자수 + C(지역)", data=df).fit()
print(model.summary().tables[1])          # 계수·p값만
print(f"설명력 R² = {model.rsquared:.3f}, n = {int(model.nobs)}")
```
열 이름에 공백·괄호가 있으면 먼저 `df = df.rename(columns={"광고 비용": "광고비"})`.

## 예측 (월별 추세·계절)
```python
from statsmodels.tsa.holtwinters import ExponentialSmoothing
s = (df.set_index("일자")["매출"].resample("MS").sum())          # 월 합계, 빈 달은 0
seasonal = "add" if len(s) >= 24 else None                        # 계절은 2년 이상일 때만
fit = ExponentialSmoothing(s, trend="add", seasonal=seasonal, seasonal_periods=12 if seasonal else None).fit()
forecast = fit.forecast(3)
resid = (s - fit.fittedvalues).std()
out = pd.DataFrame({"예측": forecast, "하한": forecast - 1.96 * resid, "상한": forecast + 1.96 * resid})
print(out.round(0).to_string())
mc.save(out.reset_index(names="월"), "매출_예측.xlsx")
```
그래프는 실제(선) + 예측(점선) + 범위(옅은 띠)로 그린다: `ax.fill_between(out.index, out["하한"], out["상한"], alpha=0.2)`.
계절 성분을 따로 보고 싶으면 `statsmodels.tsa.seasonal.seasonal_decompose(s, period=12)`.

## 군집 (비슷한 것끼리 묶기)
```python
from sklearn.preprocessing import StandardScaler
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score
cols = ["구매액", "구매횟수", "최근구매일수"]
X = StandardScaler().fit_transform(df[cols].fillna(0))
best = max(range(2, 7), key=lambda k: silhouette_score(X, KMeans(k, n_init=10, random_state=0).fit_predict(X)))
df["군집"] = KMeans(best, n_init=10, random_state=0).fit_predict(X)
print(df.groupby("군집")[cols].mean().round(1).assign(수=df["군집"].value_counts()).to_string())
```
군집마다 평균을 보고 "많이·자주 사는 고객" 처럼 사람이 읽을 이름을 붙여 보고한다.

## 이상치
```python
from sklearn.ensemble import IsolationForest
df["이상"] = IsolationForest(contamination=0.01, random_state=0).fit_predict(df[["금액"]].fillna(0)) == -1
print(df.loc[df["이상"]].sort_values("금액", ascending=False).head(20).to_string())
```

## 영향 요인 순위
```python
from sklearn.ensemble import RandomForestRegressor
X = pd.get_dummies(df[["광고비", "방문자수", "지역", "요일"]], drop_first=True).fillna(0)
rf = RandomForestRegressor(n_estimators=300, random_state=0).fit(X, df["매출"])
print(pd.Series(rf.feature_importances_, X.columns).sort_values(ascending=False).head(10).round(3).to_string())
```
중요도는 "예측에 얼마나 쓰였는지" 이지 원인의 크기가 아니다. 방향(+/-)은 회귀 계수로 말한다.
